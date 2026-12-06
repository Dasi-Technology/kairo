// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "KairoCore",
    defaultLocalization: "es",
    platforms: [
        .iOS("27.1"),
        .macOS(.v15),
    ],
    products: [
        .library(name: "KairoDomain", targets: ["KairoDomain"]),
        .library(name: "KairoNetworking", targets: ["KairoNetworking"]),
    ],
    targets: [
        .target(
            name: "KairoDomain",
            swiftSettings: [
                .swiftLanguageMode(.v6),
            ]
        ),
        .target(
            name: "KairoNetworking",
            dependencies: ["KairoDomain"],
            swiftSettings: [
                .swiftLanguageMode(.v6),
            ]
        ),
        .testTarget(
            name: "KairoCoreTests",
            dependencies: ["KairoDomain", "KairoNetworking"],
            swiftSettings: [
                .swiftLanguageMode(.v6),
            ]
        ),
    ]
)
