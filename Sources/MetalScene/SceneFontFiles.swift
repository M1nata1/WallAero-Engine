import Foundation
import WallpaperCore

/// Fonts supplied separately from a scene. A project can request an exact
/// fonts/<file> key. It cannot choose a search directory or follow a symlink.
enum SceneFontFiles {
    static func local() -> [String: URL] {
        var folders = [URL]()
        if let bundled = WallpaperEngineScene.stockFontsFolder { folders.append(bundled) }
        if let custom = ProcessInfo.processInfo.environment["WALLAERO_WE_FONTS"], custom.hasPrefix("/") {
            folders.append(URL(fileURLWithPath: custom, isDirectory: true))
        }
        // For a checkout with Wallpaper Engine alongside it, including test hosts.
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        if let binary = Bundle.main.executableURL, binary.path.hasPrefix(root.path + "/") {
            folders.append(root.deletingLastPathComponent().appendingPathComponent("WallPaperEngine/assets/fonts"))
        }
        if let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            folders.append(support.appendingPathComponent("Steam/steamapps/common/wallpaper_engine/assets/fonts"))
        }
        return index(folders)
    }

    static func index(_ folders: [URL]) -> [String: URL] {
        var files: [String: URL] = [:]
        let keys: Set<URLResourceKey> = [.isRegularFileKey, .isSymbolicLinkKey]
        for folder in folders {
            guard let entries = try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: Array(keys), options: [.skipsHiddenFiles]
            ) else { continue }
            for url in entries where ["ttf", "otf", "ttc"].contains(url.pathExtension.lowercased()) {
                let name = WallpaperEngineScene.key("fonts/" + url.lastPathComponent)
                guard files[name] == nil, let info = try? url.resourceValues(forKeys: keys),
                      info.isRegularFile == true, info.isSymbolicLink != true else { continue }
                files[name] = url
            }
        }
        return files
    }
}
