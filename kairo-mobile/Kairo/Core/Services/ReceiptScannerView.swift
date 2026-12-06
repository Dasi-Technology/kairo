import Foundation
import UIKit
import VisionKit
import SwiftUI

/// Native VisionKit document camera wrapper for scanning paper boletas & facturas with automatic perspective crop.
struct ReceiptScannerView: UIViewControllerRepresentable {
    let onScanImageData: (Data, String) -> Void
    let onCancel: () -> Void

    static var isSupported: Bool {
        VNDocumentCameraViewController.isSupported
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(onScanImageData: onScanImageData, onCancel: onCancel)
    }

    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let controller = VNDocumentCameraViewController()
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ uiViewController: VNDocumentCameraViewController, context: Context) {}

    final class Coordinator: NSObject, VNDocumentCameraViewControllerDelegate {
        let onScanImageData: (Data, String) -> Void
        let onCancel: () -> Void

        init(
            onScanImageData: @escaping (Data, String) -> Void,
            onCancel: @escaping () -> Void
        ) {
            self.onScanImageData = onScanImageData
            self.onCancel = onCancel
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            onCancel()
        }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController,
            didFailWithError error: Error
        ) {
            onCancel()
        }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController,
            didFinishWith scan: VNDocumentCameraScan
        ) {
            guard scan.pageCount > 0 else {
                onCancel()
                return
            }
            let image = scan.imageOfPage(at: 0)
            // Compress neatly under Kairo's 10 MB upload cap while keeping receipt text sharp for Gemini OCR.
            let jpegData = image.jpegData(compressionQuality: 0.82) ?? Data()
            let timestamp = Int(Date().timeIntervalSince1970)
            onScanImageData(jpegData, "boleta-\(timestamp).jpg")
        }
    }
}
