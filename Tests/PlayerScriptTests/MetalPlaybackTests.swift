import AppKit
@_spi(Testing) import MetalScene
import WallpaperCore
import XCTest

final class MetalPlaybackTests: XCTestCase {
    @MainActor
    private func stationaryScene(
        objects: [[String: Any]] = [], resources: [String: String] = [:], general: [String: Any] = [:],
        camera: [String: String]? = nil, puppets: [String: Any] = [:]
    ) throws -> MetalScenePlayer {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let url = WallpaperEngineSceneData.url(scene: folder)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: folder) }
        let base: [String: Any] = ["orthogonalprojection": ["width": 64, "height": 32], "clearcolor": "0 0 0"]
        var settings = base.merging(general) { _, value in value }
        if camera != nil { settings.removeValue(forKey: "orthogonalprojection") }
        var scene: [String: Any] = ["general": settings, "objects": objects]
        if let camera { scene["camera"] = camera }
        var files = resources
        files["scene.json"] = String(decoding: try JSONSerialization.data(withJSONObject: scene), as: UTF8.self)
        try JSONSerialization.data(withJSONObject: ["files": files, "puppets": puppets]).write(to: url)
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
    private func particleImage(
        light: [String: Any]? = nil, refract: Bool = false, perspective: Bool = false, fog: Bool = false
    ) throws -> NSBitmapImageRep {
        let particle = """
        {
          "material":"materials/test.json", "maxcount":1, "starttime":0.1,
          "emitter":[{"name":"boxrandom","rate":0,"instantaneous":1,"distancemax":"0 0 0"}],
          "initializer":[{"name":"lifetimerandom","min":10,"max":10},{"name":"sizerandom","min":96,"max":96}],
          "operator":[], "renderer":[{"name":"sprite"}]
        }
        """
        let material = """
        {"passes":[{"shader":"genericparticle","textures":["util/white"],"blending":"translucent",
                    "combos":{"LIGHTING":1,"REFRACT":\(refract ? 1 : 0)}}]}
        """
        var objects: [[String: Any]] = [["id": 1, "particle": "particles/test.json", "origin": "32 16 0"]]
        if let light { objects.append(light) }
        let player = try stationaryScene(
            objects: objects, resources: ["particles/test.json": particle, "materials/test.json": material],
            general: ["ambientcolor": "0.125 0.25 0.5", "skylightcolor": "1 0 0",
                      "clearcolor": "0.5 0.25 0.75", "fov": 50, "nearz": 0.01,
                      "fogdistance": fog, "fogdistancestart": 1, "fogdistanceend": 5,
                      "fogdistancecolor": "0 0 0"],
            camera: perspective ? ["eye": "32 16 34.312", "center": "32 16 0", "up": "0 1 0"] : nil
        )
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        XCTAssertTrue(player.notes.isEmpty, player.notes.joined())
        return NSBitmapImageRep(cgImage: image)
    }

    @MainActor
    func testParticleAmbientAndRefractionInBothProjections() throws {
        for perspective in [false, true] {
            let lit = try particleImage(perspective: perspective)
            let refracted = try particleImage(refract: true, perspective: perspective)
            var pixel = [Int](repeating: 0, count: 4)
            lit.getPixel(&pixel, atX: 32, y: 16)
            XCTAssertEqual(pixel[0], 32, accuracy: 1)
            XCTAssertEqual(pixel[1], 64, accuracy: 1)
            XCTAssertEqual(pixel[2], 128, accuracy: 1)
            refracted.getPixel(&pixel, atX: 32, y: 16)
            XCTAssertEqual(pixel[0], 16, accuracy: 1)
            XCTAssertEqual(pixel[1], 16, accuracy: 1)
            XCTAssertEqual(pixel[2], 96, accuracy: 1)
        }
    }

    @MainActor
    func testParticleWithoutNormalMapReceivesBacklight() throws {
        let bitmap = try particleImage(light: [
            "id": 2, "light": "ldirectional", "angles": "0 -0.785398 0",
            "color": "0 1 0", "intensity": 2
        ])
        var pixel = [Int](repeating: 0, count: 4)
        bitmap.getPixel(&pixel, atX: 32, y: 16)
        XCTAssertEqual(pixel[0], 32, accuracy: 1)
        XCTAssertEqual(pixel[1], 164, accuracy: 2)
        XCTAssertEqual(pixel[2], 128, accuracy: 1)
    }

    @MainActor
    func testDenseDistanceFogMakesParticleTransparent() throws {
        let bitmap = try particleImage(perspective: true, fog: true)
        var pixel = [Int](repeating: 0, count: 4)
        bitmap.getPixel(&pixel, atX: 32, y: 16)
        XCTAssertEqual(pixel[0], 128, accuracy: 1)
        XCTAssertEqual(pixel[1], 64, accuracy: 1)
        XCTAssertEqual(pixel[2], 191, accuracy: 1)
    }

    @MainActor
    func testTubeStartsAtItsOriginAndEndsAtItsLocalControlPoint() throws {
        let bitmap = try particleImage(light: [
            "id": 2, "light": "ltube", "origin": "32 16 8", "controlpoint": "16 0 0",
            "color": "1 0 0", "radius": 16, "exponent": 1, "intensity": 2
        ])
        var pixel = [Int](repeating: 0, count: 4)
        bitmap.getPixel(&pixel, atX: 16, y: 16)
        XCTAssertEqual(pixel[0], 32, accuracy: 1)
        bitmap.getPixel(&pixel, atX: 44, y: 16)
        XCTAssertEqual(pixel[0], 110, accuracy: 2)
        XCTAssertEqual(pixel[1], 64, accuracy: 1)
    }

    @MainActor
    func testMultisampleScenePreservesPriorFrameAndPartialBlitAfterDepthClear() throws {
        let player = try stationaryScene()
        defer { player.stop() }
        _ = try XCTUnwrap(player.snapshot())
        let colors = player.evaluate("""
        (() => {
          const gl = __mainCanvas.getContext('webgl2');
          function target(red, green) {
            const fb = gl.createFramebuffer();
            const tex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 2, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
            gl.clearColor(red, green, 0, 1);
            gl.clear(gl.COLOR_BUFFER_BIT);
            return fb;
          }
          const scene = target(1, 0);
          const copy = target(0, 1);
          gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
          const z = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, z);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 2, 1);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, z);
          // The first model appears after the red background has already been rendered.
          gl.clear(gl.DEPTH_BUFFER_BIT);
          gl.multisampleScene();
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, copy);
          gl.blitFramebuffer(0, 0, 1, 1, 1, 0, 2, 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, scene);
          // Force another resolve. A stale sample texture would turn the right pixel red.
          gl.clear(gl.DEPTH_BUFFER_BIT);
          const pixels = new Uint8Array(8);
          gl.readPixels(0, 0, 2, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return pixels.join(',');
        })()
        """)
        XCTAssertEqual(colors, "255,0,0,255,0,255,0,255", player.notes.joined())
    }

    @MainActor
    func testModelCoverageRetainsColorAndDepthPerSample() throws {
        let script = """
        export function init() {
          function triangle(material, x, z) {
            return {material: 'materials/' + material + '.json', vertexFormat: [IModelData.POSITION],
              vertexBuffer: new Float32Array([x-12,-12,z, x+12,-12,z, x,12,z])};
          }
          const mesh = thisScene.createModelData({shapes: [
            triangle('half', -16, 0.25), triangle('half', -16, 0.25),
            triangle('half', 16, 0.25), triangle('back', 16, 0.75)
          ]});
          thisScene.createLayer({model: mesh, origin: new Vec3(32,16,0)});
          return true;
        }
        """
        let vertex = """
        attribute vec3 a_Position;
        uniform mat4 g_ModelViewProjectionMatrix;
        void main() {
          gl_Position = mul(vec4(a_Position.xy, 0.0, 1.0), g_ModelViewProjectionMatrix);
          gl_Position.z = a_Position.z * gl_Position.w;
        }
        """
        for hdr in [false, true] {
            let player = try stationaryScene(
                objects: [["id": 1, "visible": ["value": true, "script": script]]],
                resources: [
                    "shaders/half.vert": vertex, "shaders/back.vert": vertex,
                    "shaders/half.frag": "void main() { gl_FragColor = vec4(0.8, 0.0, 0.0, 0.5); }",
                    "shaders/back.frag": "void main() { gl_FragColor = vec4(0.0, 0.0, 0.8, 1.0); }",
                    "materials/half.json": #"{"passes":[{"shader":"half","blending":"alphatocoverage","cullmode":"nocull"}]}"#,
                    "materials/back.json": #"{"passes":[{"shader":"back","blending":"normal","cullmode":"nocull"}]}"#
                ],
                general: ["hdr": hdr, "bloom": false]
            )
            defer { player.stop() }
            let bitmap = NSBitmapImageRep(cgImage: try XCTUnwrap(player.snapshot(), player.notes.joined()))
            var pixel = [Int](repeating: 0, count: 4)
            // The same half-covered triangle twice still covers just one sample.
            bitmap.getPixel(&pixel, atX: 16, y: 16)
            XCTAssertEqual(Array(pixel.prefix(3)), [102, 0, 0], player.notes.joined())
            // The farther triangle passes depth only at the other sample.
            bitmap.getPixel(&pixel, atX: 48, y: 16)
            XCTAssertEqual(Array(pixel.prefix(3)), [102, 0, 102], player.notes.joined())
        }
    }

    @MainActor
    func testModelPartsUseTheirOwnFirstPassAndSwitchBlendState() throws {
        func triangle(_ x: Float, _ name: String) -> [String: Any] {
            let vertices: [Float] = [
                x - 7, -10, 0, 0, 0, 1, 0, 0,
                x + 7, -10, 0, 0, 0, 1, 1, 0,
                x, 10, 0, 0, 0, 1, 0.5, 1
            ]
            return [
                "material": "materials/\(name).json",
                "solid": vertices.withUnsafeBytes { Data($0).base64EncodedString() },
                "triangles": ([0, 1, 2] as [UInt16]).withUnsafeBytes { Data($0).base64EncodedString() }
            ]
        }
        var mesh = triangle(-24, "glass")
        mesh["pieces"] = [triangle(-8, "opaque"), triangle(8, "coverage"), triangle(24, "plain")]
        let vertex = """
        attribute vec3 a_Position;
        uniform mat4 g_ModelViewProjectionMatrix;
        void main() { gl_Position = mul(vec4(a_Position, 1.0), g_ModelViewProjectionMatrix); }
        """
        let fragment = """
        void main() {
        #if ALPHATOCOVERAGE
          gl_FragColor = vec4(0.0, 0.8, 0.0, 0.25);
        #else
          gl_FragColor = vec4(0.8, 0.0, 0.0, 0.25);
        #endif
        }
        """
        let player = try stationaryScene(
            objects: [["id": 1, "model": "models/parts.mdl", "origin": "32 16 0", "material": "materials/plain.json"]],
            resources: [
                "shaders/bands.vert": vertex, "shaders/bands.frag": fragment,
                "materials/glass.json": #"{"passes":[{"shader":"bands","blending":"translucent","cullmode":"nocull"},{"shader":"generic4","cullmode":"nocull"}]}"#,
                "materials/opaque.json": #"{"passes":[{"shader":"bands","blending":"normal","cullmode":"nocull"}]}"#,
                "materials/coverage.json": #"{"passes":[{"shader":"bands","blending":"alphatocoverage","cullmode":"nocull"}]}"#,
                "materials/plain.json": #"{"passes":[{"shader":"generic4","combos":{"LIGHTING":0},"constantshadervalues":{"alpha":0},"cullmode":"nocull"}]}"#
            ],
            puppets: ["models/parts.mdl": mesh]
        )
        defer { player.stop() }
        let bitmap = NSBitmapImageRep(cgImage: try XCTUnwrap(player.snapshot(), player.notes.joined()))
        func rgb(_ x: Int, _ y: Int) -> [Int] {
            var pixel = [Int](repeating: 0, count: 4)
            bitmap.getPixel(&pixel, atX: x, y: y)
            return Array(pixel.prefix(3))
        }
        XCTAssertEqual(rgb(8, 16), [51, 0, 0], player.notes.joined())
        XCTAssertEqual(rgb(24, 16), [204, 0, 0])
        // A quarter coverage on a two-sample target covers one sample on alternating pixels.
        let patch = (14...17).flatMap { y in (38...41).map { x in rgb(x, y) } }
        XCTAssertEqual(patch.filter { $0 == [0, 102, 0] }.count, 8)
        XCTAssertEqual(patch.filter { $0 == [0, 0, 0] }.count, 8)
        XCTAssertEqual(rgb(56, 16), [255, 255, 255])
    }

    @MainActor
    func testModelScriptSeeksSkeletalClipAndNamedBlendTimelineIndependently() throws {
        func packed<T>(_ values: [T]) -> String { values.withUnsafeBytes { Data($0).base64EncodedString() } }
        let vertices: [Float] = [(-4, -4), (4, -4), (0, 4)].flatMap { (p: (Float, Float)) -> [Float] in
            [p.0, p.1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]
        }
        let frames = (0...30).flatMap { (frame: Int) -> [Float] in
            [Float(frame * 4), 0, 0, 0, 0, 0, 1, 1, 1]
        }
        let clip: [String: Any] = [
            "id": 42, "name": "move", "fps": 30, "length": 30, "mode": "loop",
            "frameCount": 31, "frames": packed(frames)
        ]
        let piece = [
            "corners": packed(vertices), "triangles": packed([0, 1, 2] as [UInt32]), "material": "materials/move.json"
        ]
        let model: [String: Any] = ["skinned": [piece], "bones": [["parent": -1]], "animations": [clip]]
        let blend: [String: Any] = [
            "value": 0, "animation": [
                "c0": [["frame": 0, "value": 0], ["frame": 30, "value": 1]],
                "options": ["name": "happy", "mode": "single", "fps": 30, "length": 30, "startpaused": true]
            ] as [String: Any]
        ]
        let script = """
        export function init() {
          let layer = thisLayer.getAnimationLayer('Joy');
          layer.pause();
          layer.setFrame(10);
          let track = layer.getAnimation('happy');
          if (!track.isPlaying()) {
            track.play();
            track.pause();
            track.setFrame(15);
          }
          return true;
        }
        """
        let player = try stationaryScene(objects: [[
            "id": 1, "model": "models/move.mdl", "origin": "16 16 0",
            "visible": ["value": true, "script": script],
            "animationlayers": [["animation": 42, "name": "Joy", "blend": blend]]
        ]], resources: [
            "materials/move.json": #"{"passes":[{"shader":"move","cullmode":"nocull"}]}"#,
            "shaders/move.vert": """
            attribute vec3 a_Position;
            uniform mat4 g_ModelMatrix;
            uniform mat4 g_ViewProjectionMatrix;
            uniform mat4x3 g_Bones[BONECOUNT];
            void main() {
              vec3 p = mul(vec4(a_Position, 1.0), g_Bones[0]);
              gl_Position = mul(mul(vec4(p, 1.0), g_ModelMatrix), g_ViewProjectionMatrix);
            }
            """,
            "shaders/move.frag": "void main() { gl_FragColor = vec4(1.0); }"
        ], puppets: ["models/move.mdl": model])
        defer { player.stop() }
        let bitmap = NSBitmapImageRep(cgImage: try XCTUnwrap(player.snapshot(), player.notes.joined()))
        var pixel = [Int](repeating: 0, count: 4)
        // WE 2.8.42 samples pose 11 at frame 10 and 30 fps. Half weight gives x = 16 + 44 / 2.
        bitmap.getPixel(&pixel, atX: 39, y: 16)
        XCTAssertEqual(pixel[0], 255, player.notes.joined())
        bitmap.getPixel(&pixel, atX: 16, y: 16)
        XCTAssertEqual(pixel[0], 0)
        XCTAssertTrue(player.notes.isEmpty, player.notes.joined())
    }

    @MainActor
    func testImportedModelShaderBlendsTwoBonesAndReadsSignedTangents() throws {
        func packed<T>(_ values: [T]) -> String { values.withUnsafeBytes { Data($0).base64EncodedString() } }
        let vertices: [Float] = [(-8, -8), (8, -8), (0, 8)].flatMap { (point: (Float, Float)) -> [Float] in
            [point.0, point.1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0.75, 0.25, 0, 0]
        }
        let piece = [
            "corners": packed(vertices), "triangles": packed([0, 1, 2] as [UInt32]),
            "tangents": packed(Array(repeating: [1, 0, 0, -1] as [Float], count: 3).flatMap { $0 }),
            "material": "materials/rig.json"
        ]
        // Both frames hold the same pose. Translating bone 1 by 32 moves this triangle by 24.
        let frames: [Float] = [0, 0, 32, 32].flatMap { (x: Float) -> [Float] in [x, 0, 0, 0, 0, 0, 1, 1, 1] }
        let animation: [String: Any] = [
            "id": 1, "fps": 30, "length": 1, "mode": "loop", "frameCount": 2, "frames": packed(frames)
        ]
        let model: [String: Any] = [
            "skinned": [piece], "bones": [["parent": -1], ["parent": 0]], "animations": [animation]
        ]
        let vertex = """
        attribute vec3 a_Position;
        attribute vec3 a_Normal;
        attribute vec4 a_Tangent4;
        uniform mat4 g_ModelMatrix;
        uniform mat4 g_ViewProjectionMatrix;
        uniform mat3 g_NormalModelMatrix;
        varying vec3 v_Data;
        #if SKINNING
        uniform mat4x3 g_Bones[BONECOUNT];
        attribute uvec4 a_BlendIndices;
        attribute vec4 a_BlendWeights;
        #endif
        void main() {
          vec3 p = a_Position;
          v_Data = vec3(0.0);
        #if SKINNING
          mat4x3 skin = g_Bones[a_BlendIndices.x] * a_BlendWeights.x + g_Bones[a_BlendIndices.y] * a_BlendWeights.y;
          p = mul(vec4(p, 1.0), skin);
          v_Data = vec3(-a_Tangent4.w, a_BlendWeights.y, mul(a_Normal, g_NormalModelMatrix).z);
        #endif
          gl_Position = mul(mul(vec4(p, 1.0), g_ModelMatrix), g_ViewProjectionMatrix);
        }
        """
        let player = try stationaryScene(
            objects: [["id": 1, "model": "models/rig.mdl", "origin": "16 16 0", "animationlayers": [["animation": 1]]]],
            resources: [
                "shaders/rig.vert": vertex,
                "shaders/rig.frag": "varying vec3 v_Data;\nvoid main() { gl_FragColor = vec4(v_Data, 1.0); }",
                "materials/rig.json": #"{"passes":[{"shader":"rig","cullmode":"nocull"}]}"#
            ],
            puppets: ["models/rig.mdl": model]
        )
        defer { player.stop() }
        let bitmap = NSBitmapImageRep(cgImage: try XCTUnwrap(player.snapshot(), player.notes.joined()))
        var pixel = [Int](repeating: 0, count: 4)
        bitmap.getPixel(&pixel, atX: 16, y: 16)
        XCTAssertEqual(Array(pixel.prefix(3)), [0, 0, 0])
        bitmap.getPixel(&pixel, atX: 40, y: 16)
        XCTAssertEqual(pixel[0], 255, player.notes.joined())
        XCTAssertEqual(pixel[1], 64, accuracy: 1)
        XCTAssertEqual(pixel[2], 255)
    }

    @MainActor
    func testCustomMeshShaderReadsSignedTangentAndUpdatedColorAlongsideStandardPart() throws {
        let script = """
        export function init() {
          const data = new Float32Array(3 * 11);
          for (let i = 0; i < 3; ++i) {
            const xy = [[-10,-10],[10,-10],[0,10]][i];
            data.set([xy[0], xy[1], 0, 1,0,0,-1, 0,0,0,1], i * 11);
          }
          const mesh = thisScene.createModelData({shapes: [{
            material: 'materials/mesh.json',
            vertexFormat: [IModelData.POSITION, IModelData.TANGENT_SIGNED, IModelData.COLOR],
            vertexBuffer: data, isVertexBufferDynamic: true
          }, {
            material: 'materials/plain.json', vertexFormat: [IModelData.POSITION],
            vertexBuffer: new Float32Array([22,-10,0, 42,-10,0, 32,10,0])
          }]});
          thisScene.createLayer({model: mesh, origin: new Vec3(16,16,0)});
          for (let i = 0; i < 3; ++i) data.set([0,0,0.8,0.4], i * 11 + 7);
          mesh.applyData({vertexBuffer: data});
          return true;
        }
        """
        let vertex = """
        attribute vec3 a_Position;
        attribute vec4 a_Tangent4;
        attribute vec4 a_Color;
        uniform mat4 g_ModelViewProjectionMatrix;
        varying vec3 v_Data;
        void main() {
          gl_Position = mul(vec4(a_Position, 1.0), g_ModelViewProjectionMatrix);
          v_Data = vec3(a_Tangent4.w * 0.5 + 0.5, a_Color.a, a_Color.b);
        }
        """
        let fragment = """
        varying vec3 v_Data;
        uniform float g_Factor; // {"material":"factor","default":0.5}
        void main() { gl_FragColor = vec4(v_Data * g_Factor, 1.0); }
        """
        let player = try stationaryScene(
            objects: [["id": 1, "visible": ["value": true, "script": script]]],
            resources: [
                "shaders/mesh.vert": vertex, "shaders/mesh.frag": fragment,
                "materials/mesh.json": #"{"passes":[{"shader":"mesh","constantshadervalues":{"factor":0.75},"cullmode":"nocull"}]}"#,
                "materials/plain.json": #"{"passes":[{"shader":"generic4","combos":{"LIGHTING":0,"FOG":0},"cullmode":"nocull"}]}"#
            ]
        )
        defer { player.stop() }
        let image = try XCTUnwrap(player.snapshot(), player.notes.joined())
        let bitmap = NSBitmapImageRep(cgImage: image)
        // Compare the stored channel values before display profile conversion.
        var pixel = [Int](repeating: 0, count: 4)
        bitmap.getPixel(&pixel, atX: 16, y: 16)
        XCTAssertEqual(pixel[0], 0)
        XCTAssertEqual(pixel[1], 76, accuracy: 1, player.notes.joined())
        XCTAssertEqual(pixel[2], 153, accuracy: 1)
        bitmap.getPixel(&pixel, atX: 48, y: 16)
        XCTAssertGreaterThan(pixel[0], 250, player.notes.joined())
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
