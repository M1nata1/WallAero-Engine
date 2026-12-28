import Foundation
@_spi(Testing) import MetalScene
import WallpaperCore
import XCTest

final class MetalPlaybackTests: XCTestCase {
    @MainActor
    private func stationaryScene() throws -> MetalScenePlayer {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let url = WallpaperEngineSceneData.url(scene: folder)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: folder) }
        let scene = #"{"general":{"orthogonalprojection":{"width":64,"height":32}},"objects":[]}"#
        try JSONSerialization.data(withJSONObject: ["files": ["scene.json": scene]]).write(to: url)
        guard let player = MetalScenePlayer(folder: folder, engineScript: WallpaperEngineRuntime.script) else {
            throw XCTSkip("Metal is unavailable")
        }
        player.setViewSize(CGSize(width: 64, height: 32), scale: 1)
        player.start(settings: [:], changes: [:], fit: "cover", position: 50)
        return player
    }

    @MainActor
    func testClockSleepsUntilAnotherFrameIsRequested() async throws {
        let player = try stationaryScene()
        defer { player.stop() }
        XCTAssertTrue(player.frameClockActive)
        XCTAssertNotNil(player.snapshot(), player.notes.joined())
        XCTAssertFalse(player.frameClockActive)
        player.frameRate = 60
        player.setPlaying(true)
        player.setViewSize(CGSize(width: 64, height: 32), scale: 1)
        XCTAssertFalse(player.frameClockActive)

        // A callback can request the next frame while the previous one is being delivered.
        _ = player.evaluate("var count = 0; requestAnimationFrame(function again() { if (++count < 2) requestAnimationFrame(again); });")
        XCTAssertTrue(player.frameClockActive)
        _ = player.snapshot()
        XCTAssertTrue(player.frameClockActive)
        _ = player.snapshot()
        XCTAssertEqual(player.evaluate("count"), "2")
        XCTAssertFalse(player.frameClockActive)

        player.setViewSize(CGSize(width: 32, height: 16), scale: 1)
        XCTAssertTrue(player.frameClockActive)
        XCTAssertEqual(player.snapshot()?.width, 32)
        XCTAssertFalse(player.frameClockActive)
    }

    @MainActor
    func testPausedSceneKeepsPendingFrameUntilResume() async throws {
        let player = try stationaryScene()
        defer { player.stop() }
        XCTAssertNotNil(player.snapshot())
        // Allow the player's initial 1.5 s grace period for loading images to end.
        try await Task.sleep(nanoseconds: 1_600_000_000)
        player.setPlaying(false)
        _ = player.evaluate("var delivered = false; requestAnimationFrame(function () { delivered = true; });")
        XCTAssertFalse(player.frameClockActive)
        XCTAssertEqual(player.evaluate("delivered"), "false")
        player.setPlaying(true)
        XCTAssertTrue(player.frameClockActive)
        _ = player.snapshot()
        XCTAssertEqual(player.evaluate("delivered"), "true")
        XCTAssertFalse(player.frameClockActive)
    }

    @MainActor
    func testCoveredMirrorCatchesUpWithoutAnotherSceneFrame() async throws {
        let player = try stationaryScene()
        defer { player.stop() }
        let mirror = player.makeMirror()
        player.setMirrorSize(mirror, CGSize(width: 64, height: 32), scale: 1)
        player.setMirrorVisible(mirror, false)
        XCTAssertNotNil(player.snapshot())
        XCTAssertEqual(player.mirroredFrames, 0)
        player.setMirrorVisible(mirror, true)
        XCTAssertEqual(player.mirroredFrames, 1)
        player.setMirrorVisible(mirror, true)
        XCTAssertEqual(player.mirroredFrames, 1)
        XCTAssertFalse(player.frameClockActive)
    }
}
