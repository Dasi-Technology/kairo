import KairoDomain
import KairoNetworking
import SwiftUI

struct GlobalSearchView: View {
    @Environment(AppState.self) private var appState

    @State private var query = ""
    @State private var documents: [DocumentDTO] = []
    @State private var suppliers: [SupplierDTO] = []
    @State private var isLoading = false

    private var filteredDocuments: [DocumentDTO] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty else { return Array(documents.prefix(20)) }
        let cleanQ = ChileanRut.clean(trimmed).lowercased()

        return documents.filter { doc in
            let haystack = "\(doc.folio ?? "") \(doc.counterparty.name) \(doc.counterparty.rut) \(doc.category ?? "") \(doc.docType) \(doc.status)".lowercased()
            if haystack.contains(trimmed) { return true }
            if cleanQ.count >= 3 && ChileanRut.clean(doc.counterparty.rut).lowercased().contains(cleanQ) {
                return true
            }
            return false
        }
    }

    private var filteredSuppliers: [SupplierDTO] {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty else { return [] }
        let cleanQ = ChileanRut.clean(trimmed).lowercased()

        return suppliers.filter { s in
            s.name.lowercased().contains(trimmed)
                || s.rut.lowercased().contains(trimmed)
                || (cleanQ.count >= 3 && ChileanRut.clean(s.rut).lowercased().contains(cleanQ))
        }
    }

    var body: some View {
        NavigationStack {
            List {
                if isLoading && documents.isEmpty {
                    Section("Documentos") {
                        ForEach(0..<4, id: \.self) { _ in
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("Proveedor de ejemplo SpA").font(.subheadline.weight(.semibold))
                                    Text("FACTURA #1234 · 76.539.813-4").font(.caption)
                                }
                                Spacer()
                                Text("$1.250.000").font(.subheadline.weight(.bold))
                            }
                            .kairoSkeleton(true)
                        }
                    }
                } else {
                    if !filteredSuppliers.isEmpty {
                        Section("Proveedores (\(filteredSuppliers.count))") {
                            ForEach(filteredSuppliers) { sup in
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(sup.name)
                                            .font(.subheadline.weight(.semibold))
                                        Text(sup.rut)
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                            .monospacedDigit()
                                    }
                                    Spacer()
                                    RiskBadge(level: sup.cromaRiskLevel)
                                }
                            }
                        }
                    }

                    Section("Documentos (\(filteredDocuments.count))") {
                        if filteredDocuments.isEmpty {
                            KairoEmptyStateView(
                                title: "Sin resultados",
                                systemImage: "magnifyingglass",
                                description: "No encontramos documentos para \"\(query)\"."
                            )
                        } else {
                            ForEach(filteredDocuments) { doc in
                                Button {
                                    appState.openDocument(doc)
                                } label: {
                                    HStack(alignment: .top, spacing: 10) {
                                        Image(systemName: "doc.text.fill")
                                            .foregroundStyle(Color.kairoCobalt)
                                            .padding(.top, 2)
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(doc.counterparty.name)
                                                .font(.subheadline.weight(.semibold))
                                                .foregroundStyle(.primary)
                                            Text("\(doc.docType) #\(doc.folio ?? "S/N") · \(doc.counterparty.rut)")
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                                .monospacedDigit()
                                        }
                                        Spacer(minLength: 6)
                                        VStack(alignment: .trailing, spacing: 4) {
                                            CLPAmountText(amount: doc.totalAmount)
                                                .font(.subheadline.weight(.bold))
                                                .foregroundStyle(.primary)
                                            StatusBadge(status: doc.status)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            .navigationTitle("Buscar")
            .searchable(text: $query, prompt: "Folio, proveedor, RUT o categoría")
            .refreshable {
                await load()
            }
            .task(id: appState.refreshVersion) {
                await load()
            }
        }
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        async let docsRes: DocumentsHubResponse? = try? await appState.apiClient.request("/api/documents")
        async let supRes: SuppliersListResponse? = try? await appState.apiClient.request("/api/suppliers")

        if let docs = await docsRes {
            documents = docs.documents
        }
        if let sups = await supRes {
            suppliers = sups.suppliers
        }
    }
}
