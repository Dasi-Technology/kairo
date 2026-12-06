import KairoDomain
import SwiftUI
import UIKit
import UniformTypeIdentifiers

@objc(ShareViewController)
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()

        let hosting = UIHostingController(
            rootView: ShareReceiptView(
                extensionContext: extensionContext,
                onComplete: { [weak self] openURL in
                    if let openURL {
                        self?.openHostApp(url: openURL)
                    }
                    self?.extensionContext?.completeRequest(returningItems: nil)
                },
                onCancel: { [weak self] in
                    self?.extensionContext?.cancelRequest(
                        withError: NSError(domain: "KairoShare", code: 0)
                    )
                }
            )
        )

        addChild(hosting)
        hosting.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(hosting.view)
        NSLayoutConstraint.activate([
            hosting.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            hosting.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            hosting.view.topAnchor.constraint(equalTo: view.topAnchor),
            hosting.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        hosting.didMove(toParent: self)
    }

    private func openHostApp(url: URL) {
        var responder: UIResponder? = self
        while let current = responder {
            if let application = current as? UIApplication {
                application.open(url, options: [:], completionHandler: nil)
                return
            }
            responder = current.next
        }
    }
}

private struct ShareReceiptView: View {
    let extensionContext: NSExtensionContext?
    let onComplete: (URL?) -> Void
    let onCancel: () -> Void

    @State private var statusText = "Preparando comprobante para Gemini OCR…"
    @State private var previewImage: UIImage?
    @State private var filename = "comprobante"
    @State private var stagedReady = false
    @State private var errorMessage: String?

    private let cobalt = Color(red: 0.149, green: 0.337, blue: 0.851)

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                if let previewImage {
                    Image(uiImage: previewImage)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 220)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else {
                    Image(systemName: "doc.viewfinder.fill")
                        .font(.system(size: 48))
                        .foregroundStyle(cobalt)
                        .padding(.top, 16)
                }

                Text(filename)
                    .font(.headline.weight(.semibold))
                    .lineLimit(1)

                Text(errorMessage ?? statusText)
                    .font(.subheadline)
                    .foregroundStyle(errorMessage != nil ? Color.red : Color.secondary)
                    .multilineTextAlignment(.center)

                Spacer()

                Button {
                    onComplete(URL(string: "kairo://import"))
                } label: {
                    Label("Abrir en Kairo OCR", systemImage: "sparkles")
                        .font(.headline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.borderedProminent)
                .tint(cobalt)
                .disabled(!stagedReady)
            }
            .padding(20)
            .navigationTitle("Enviar a Kairo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar", action: onCancel)
                }
            }
            .task {
                await extractSharedAttachment()
            }
        }
    }

    private func extractSharedAttachment() async {
        guard let items = extensionContext?.inputItems as? [NSExtensionItem] else {
            errorMessage = "No se encontró ningún archivo compartido."
            return
        }

        let providers = items.flatMap { $0.attachments ?? [] }

        if let pdfProvider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.pdf.identifier) }) {
            do {
                let loaded = try await pdfProvider.loadItem(forTypeIdentifier: UTType.pdf.identifier)
                let data: Data?
                var name = "factura-\(Int(Date().timeIntervalSince1970)).pdf"
                if let url = loaded as? URL {
                    name = url.lastPathComponent
                    data = try? Data(contentsOf: url)
                } else if let raw = loaded as? Data {
                    data = raw
                } else {
                    data = nil
                }
                guard let data else {
                    errorMessage = "No se pudo leer el PDF compartido."
                    return
                }
                filename = name
                if KairoSharedStore.stageSharedReceipt(data: data, filename: name, mimeType: "application/pdf") != nil {
                    stagedReady = true
                    statusText = "PDF listo para extracción automática con Gemini."
                } else {
                    errorMessage = "No se pudo guardar temporalmente el PDF."
                }
            } catch {
                errorMessage = error.localizedDescription
            }
            return
        }

        if let imgProvider = providers.first(where: { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }) {
            do {
                let loaded = try await imgProvider.loadItem(forTypeIdentifier: UTType.image.identifier)
                let uiImage: UIImage?
                if let img = loaded as? UIImage {
                    uiImage = img
                } else if let url = loaded as? URL, let raw = try? Data(contentsOf: url) {
                    uiImage = UIImage(data: raw)
                } else if let raw = loaded as? Data {
                    uiImage = UIImage(data: raw)
                } else {
                    uiImage = nil
                }
                guard let uiImage, let jpeg = uiImage.jpegData(compressionQuality: 0.82) else {
                    errorMessage = "No se pudo procesar la imagen compartida."
                    return
                }
                previewImage = uiImage
                let name = "boleta-\(Int(Date().timeIntervalSince1970)).jpg"
                filename = name
                if KairoSharedStore.stageSharedReceipt(data: jpeg, filename: name, mimeType: "image/jpeg") != nil {
                    stagedReady = true
                    statusText = "Imagen lista para extracción automática con Gemini."
                } else {
                    errorMessage = "No se pudo guardar temporalmente la imagen."
                }
            } catch {
                errorMessage = error.localizedDescription
            }
            return
        }

        errorMessage = "Comparte una imagen (JPG/PNG/HEIC) o un PDF de factura."
    }
}
