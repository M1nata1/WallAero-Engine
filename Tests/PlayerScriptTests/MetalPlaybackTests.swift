import AppKit
@_spi(Testing) import MetalScene
import WallpaperCore
import XCTest

final class MetalPlaybackTests: XCTestCase {
    @MainActor
    private func stationaryScene(
        objects: [[String: Any]] = [], resources: [String: String] = [:], general: [String: Any] = [:]
    ) throws -> MetalScenePlayer {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let url = WallpaperEngineSceneData.url(scene: folder)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: folder) }
        let base: [String: Any] = ["orthogonalprojection": ["width": 64, "height": 32], "clearcolor": "0 0 0"]
        let scene: [String: Any] = ["general": base.merging(general) { _, value in value }, "objects": objects]
        var files = resources
        files["scene.json"] = String(decoding: try JSONSerialization.data(withJSONObject: scene), as: UTF8.self)
        try JSONSerialization.data(withJSONObject: ["files": files]).write(to: url)
        guard let player = MetalScenePlayer(folder: folder, engineScript: WallpaperEngineRuntime.script) else {
            throw XCTSkip("Metal is unavailable")
        }
        player.setViewSize(CGSize(width: 64, height: 32), scale: 1)
        player.start(settings: [:], changes: [:], fit: "cover", position: 50)
        return player
    }

    @MainActor
    func testHDRBloomPreservesHighlightsAndWeightsPyramidLevels() async throws {
        // Red exceeds the threshold. Measure green so the display clamp cannot hide the gain.
        let player = try stationaryScene(general: [
            "clearcolor": "2 0.25 0", "hdr": true, "bloom": true, "bloomstrength": 0,
            "bloomhdriterations": 5, "bloomhdrscatter": 2, "bloomhdrstrength": 0.5,
            "bloomhdrthreshold": 1, "bloomhdrfeather": 0
        ])
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        var pixel = [Int](repeating: 0, count: 4)
        NSBitmapImageRep(cgImage: image).getPixel(&pixel, atX: 32, y: 16)
        XCTAssertEqual(Double(pixel[1]) / 255, 0.465, accuracy: 0.015, player.notes.joined())
        XCTAssertLessThan(Double(pixel[2]) / 255, 0.01)
    }

    @MainActor
    func testHDRBloomFeatherAndTintAtThreshold() async throws {
        let player = try stationaryScene(general: [
            "clearcolor": "0.5 0.5 0.5", "hdr": true, "bloom": true, "bloomtint": "1 0 0",
            "bloomhdriterations": 2, "bloomhdrscatter": 1, "bloomhdrstrength": 2,
            "bloomhdrthreshold": 0.5, "bloomhdrfeather": 0.5
        ])
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        var pixel = [Int](repeating: 0, count: 4)
        NSBitmapImageRep(cgImage: image).getPixel(&pixel, atX: 32, y: 16)
        XCTAssertEqual(Double(pixel[0]) / 255, 0.625, accuracy: 0.015, player.notes.joined())
        XCTAssertEqual(Double(pixel[1]) / 255, 0.5, accuracy: 0.015)
    }

    @MainActor
    func testSingleHDRIterationConvertsLinearColorToSRGB() async throws {
        let player = try stationaryScene(general: [
            "clearcolor": "0.25 0.5 0.75", "hdr": true, "bloom": true, "bloomhdriterations": 1
        ])
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        var pixel = [Int](repeating: 0, count: 4)
        NSBitmapImageRep(cgImage: image).getPixel(&pixel, atX: 32, y: 16)
        XCTAssertEqual(pixel[0], 137, accuracy: 1)
        XCTAssertEqual(pixel[1], 188, accuracy: 1)
        XCTAssertEqual(pixel[2], 225, accuracy: 1)
    }

    @MainActor
    func testSharedModelRendersUpdatedVerticesUntilLastLayerIsRemoved() async throws {
        let script = """
        const material = engine.registerAsset('materials/plain.json', true);
        export function init() {
          const mesh = thisScene.createModelData({ shapes: [{
            material, vertexFormat: [IModelData.POSITION], isVertexBufferDynamic: true,
            vertexBuffer: new Float32Array(9), indexBuffer: new Uint16Array([0, 1, 2])
          }] });
          const left = thisScene.createLayer(mesh);
          left.origin = new Vec3(16, 16, 0);
          const right = thisScene.createLayer({ model: mesh, origin: new Vec3(48, 16, 0) });
          mesh.applyData({ vertexBuffer: new Float32Array([-10,-10,0, 10,-10,0, 0,10,0]) });
          thisScene.destroyModelData(mesh);
          thisScene.destroyLayer(left);
          return true;
        }
        """
        let material = #"{"passes":[{"shader":"generic4","combos":{"LIGHTING":0,"FOG":0},"cullmode":"nocull"}]}"#
        let player = try stationaryScene(
            objects: [["id": 1, "visible": ["value": true, "script": script]]],
            resources: ["materials/plain.json": material]
        )
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        let bitmap = NSBitmapImageRep(cgImage: image)
        let left = try XCTUnwrap(bitmap.colorAt(x: 16, y: 16)?.usingColorSpace(.sRGB))
        let right = try XCTUnwrap(bitmap.colorAt(x: 48, y: 16)?.usingColorSpace(.sRGB))
        XCTAssertLessThan(left.redComponent, 0.05)
        XCTAssertGreaterThan(right.redComponent, 0.95, player.notes.joined())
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
