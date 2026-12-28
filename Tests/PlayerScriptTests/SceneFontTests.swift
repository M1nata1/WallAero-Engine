import CoreText
import Foundation
@testable import MetalScene
import WallpaperCore
import XCTest

final class SceneFontTests: XCTestCase {
    func testLookupUsesOnlyFontFilesInTheGivenFolders() throws {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let first = root.appendingPathComponent("first")
        let second = root.appendingPathComponent("second")
        try fm.createDirectory(at: first, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: root) }
        try fm.createDirectory(at: second, withIntermediateDirectories: true)
        let face = first.appendingPathComponent("Type.TTF")
        try Data().write(to: face)
        try Data().write(to: first.appendingPathComponent("License.txt"))
        try Data().write(to: second.appendingPathComponent("type.ttf"))
        try fm.createSymbolicLink(at: first.appendingPathComponent("Link.otf"), withDestinationURL: face)
        try fm.createDirectory(at: second.appendingPathComponent("Fake.ttc"), withIntermediateDirectories: false)
        let files = SceneFontFiles.index([first, second])
        XCTAssertEqual(files.count, 1)
        XCTAssertEqual(files["fonts/type.ttf"]?.lastPathComponent, "Type.TTF")
        XCTAssertNil(files["fonts/../type.ttf"])
    }

    func testPlayersKeepSeparateFacesForTheSameAlias() throws {
        let folder = try XCTUnwrap(WallpaperEngineScene.stockFontsFolder)
        let a = Canvas2D.Fonts(), b = Canvas2D.Fonts()
        let one = Canvas2D(width: 64, height: 64, fonts: a)
        let two = Canvas2D(width: 64, height: 64, fonts: b)
        let alias = "wallaero-font-1"
        let style = "16px \"\(alias)\", sans-serif"
        XCTAssertTrue(a.load(folder.appendingPathComponent("RobotoMono-Regular.ttf"), as: alias))
        let name = CTFontCopyPostScriptName(one.font(from: style)) as String
        XCTAssertTrue(name.contains("RobotoMono"))
        XCTAssertTrue(b.load(folder.appendingPathComponent("NotoSans-Regular.ttf"), as: alias))
        XCTAssertTrue((CTFontCopyPostScriptName(two.font(from: style)) as String).contains("NotoSans"))
        XCTAssertEqual(CTFontCopyPostScriptName(one.font(from: style)) as String, name)
    }
}
