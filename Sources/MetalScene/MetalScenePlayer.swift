import AppKit
import CoreVideo
import Foundation
import JavaScriptCore
import Metal
import QuartzCore
import ShaderTranslation
import WallpaperCore

/// A scene of Wallpaper Engine's drawn by the app itself: the scene player — the same script
/// the scene's page runs in Chromium — runs in JavaScriptCore, and what it asks of WebGL is done
/// with Metal (`MetalGL`). No web engine, no second process, no copy of every frame on its way
/// to the screen.
public final class MetalScenePlayer {
    /// What the scene is shown in: the view's layer. The canvas lies in it as a page's canvas
    /// does with `object-fit`, cut or with bars.
    public let layer: CALayer
    /// What the scene is drawn into.
    private let metalLayer: CAMetalLayer
    public private(set) var notes: [String] = []
    /// Frames a second; nought for as many as the screen shows.
    public var frameRate: Int = 30 { didSet { if frameRate != oldValue { updateClock() } } }
    /// Frames a second of the screen the scene is on, for a `frameRate` of nought.
    public var screenRate: Int = 60 { didSet { if screenRate != oldValue && frameRate <= 0 { updateClock() } } }
    /// Set before `start` when the scene is drawn for the lock screen: what is not to be
    /// seen there is left out.
    public var rendersStill = false
    /// Whether the scene's time is the editor's: it stands until the editor plays it, and goes
    /// to the moments the editor names. Set before the scene starts.
    public var followsEditorClock = false
    /// For a test that must come out the same each time: the date the scene is told, in
    /// milliseconds since 1970, going on only with the scene's own time. Set before `start`.
    public var testEpoch: Double?
    /// Set to keep how long each frame took to make and hand to the screen, in milliseconds
    /// (the scene's script and the encoding of its drawing, not the GPU's own work).
    public var measuresFrames = false
    public private(set) var frameTimes: [Double] = []
    /// Called when the scene's first frame is on the screen.
    public var onFirstFrame: (() -> Void)?
    private var toldFirstFrame = false

    private let folder: URL
    private let engineScript: String
    private let context: JSContext
    private let gl: MetalGL
    private let textureCache: CVMetalTextureCache?
    private var canvases: [Int: Canvas2D] = [:]
    private let fonts = Canvas2D.Fonts()
    private lazy var stockFonts = SceneFontFiles.local()
    private var media: [Int: MediaElement] = [:]
    private var captured: [Int: GLSource] = [:]
    private var nextHandle = 1
    private var timers: [Int: Timer] = [:]
    private var frameWanted = false
    private var clock: Timer?
    private var lastFrameTime = 0.0
    private var running = false
    private var playing = true
    /// The memory new pixels of a texture reach the scene through, and the scene's name for it.
    private var paintPixels: (memory: UnsafeMutableRawPointer?, size: Int, array: JSValue?) = (nil, 0, nil)
    private let started = CACurrentMediaTime()
    /// The page's size in points, and pixels to a point.
    private var size = CGSize(width: 1, height: 1), scale: CGFloat = 2
    /// How the canvas fills the view: `object-fit` and `object-position` of a page's canvas.
    private var fit = "cover", position = 50.0

    /// The scene's videos as files AVFoundation plays, by the address the scene gives them.
    public var videoFiles: [String: URL] = [:]

    /// Whether a script of the scene listens to the Mac's sound.
    public private(set) var listensToSound = false
    public var onListensToSound: ((Bool) -> Void)?
    /// Whether a script of the scene wants to know what music the Mac plays.
    public private(set) var listensToMedia = false
    public var onListensToMedia: ((Bool) -> Void)?

    /// - Parameters:
    ///   - folder: the scene's folder, where its `engine/files.js` and the files it names are.
    ///   - engineScript: the scene player (`WallpaperEngineRuntime.script`).
    public init?(folder: URL, engineScript: String) {
        guard let device = MTLCreateSystemDefaultDevice(), let gl = MetalGL(device: device), let context = JSContext() else { return nil }
        self.folder = folder
        self.engineScript = engineScript
        self.gl = gl
        self.context = context
        layer = CALayer()
        layer.masksToBounds = true
        layer.isOpaque = true
        layer.backgroundColor = CGColor(gray: 0, alpha: 1)
        metalLayer = CAMetalLayer()
        metalLayer.device = device
        metalLayer.pixelFormat = .rgba8Unorm
        metalLayer.framebufferOnly = false
        metalLayer.contentsGravity = .resize
        metalLayer.isOpaque = true
        metalLayer.backgroundColor = CGColor(gray: 0, alpha: 1)
        layer.addSublayer(metalLayer)
        gl.layer = metalLayer
        var cache: CVMetalTextureCache?
        CVMetalTextureCacheCreate(nil, nil, device, nil, &cache)
        textureCache = cache
        gl.sources = { [weak self] handle in self?.captured.removeValue(forKey: handle) }
        context.exceptionHandler = { [weak self] _, exception in
            let text = exception?.toString() ?? "an error"
            let line = exception?.objectForKeyedSubscript("line")?.toString() ?? "?"
            let stack = exception?.objectForKeyedSubscript("stack")?.toString() ?? ""
            self?.note("script: \(text) at line \(line) \(stack.prefix(400))")
        }
        installNative()
    }

    deinit {
        stop()
        paintPixels.memory?.deallocate()
    }

    private func note(_ text: String) {
        if notes.count < 200 { notes.append(text) }
    }

    // MARK: Starting and stopping

    /// Plays the scene: its files, its settings by the names the scene has for them, what the
    /// editor changed of it, and how it fills the screen.
    public func start(settings: [String: Any], changes: [String: Any], fit: String, position: Double) {
        self.fit = fit
        self.position = position
        context.evaluateScript(MetalSceneScripts.environment, withSourceURL: URL(string: "wallaero://environment.js"))
        context.evaluateScript(MetalSceneScripts.metalGL, withSourceURL: URL(string: "wallaero://metalgl.js"))
        run(.host(hostSettings))
        if rendersStill { run(.drawsStill) }
        if followsEditorClock { run(.followsEditorClock) }
        if let testEpoch { run(.testEpoch(testEpoch)) }
        applySize()
        guard giveSceneData() else { return }
        context.evaluateScript(engineScript, withSourceURL: URL(string: "wallaero://engine.js"))
        #if DEBUG
        // The player's table and the app's list of what it asks must be the same.
        if let mismatch = PlayerQueries.mismatch(context.evaluateScript(PlayerQueries.namesScript)?.toString()) {
            note(mismatch)
            assertionFailure(mismatch)
        }
        #endif
        run(.start(settings: JSONValue(any: settings), changes: JSONValue(any: changes), fit: fit, position: position))
        running = true
        updateClock()
    }

    public func stop() {
        running = false
        updateClock()
        timers.values.forEach { $0.invalidate() }
        timers.removeAll()
        media.values.forEach { $0.call("remove") }
        run(.stop)
        frameWanted = false
    }

    /// Pauses and resumes: a paused scene draws nothing and asks for nothing.
    public func setPlaying(_ playing: Bool, rate: Double = 1) {
        let changed = self.playing != playing
        guard changed || hostSettings.rate != rate else { return }
        self.playing = playing
        host(PlayerHostSettings(rate: rate, playing: playing))
        guard changed else { return }
        media.values.forEach { if $0.kind != .image { $0.call(playing ? "resume" : "suspend") } }
        // A scene with only a video may have gone idle while the video was suspended.
        if playing, running { run(.wake) }
        updateClock()
    }

    /// The wallpaper's sound: every sound of the scene plays at its share of `volume`.
    public func setAudio(muted: Bool, volume: Float) {
        host(PlayerHostSettings(muted: muted, volume: Double(max(0, min(1, volume)))))
    }

    /// What the app says of the wallpaper's media, kept for a scene not started yet.
    private var hostSettings = PlayerHostSettings(rate: 1, muted: true, volume: 1, playing: true)
    private func host(_ settings: PlayerHostSettings) {
        hostSettings.rate = settings.rate ?? hostSettings.rate
        hostSettings.muted = settings.muted ?? hostSettings.muted
        hostSettings.volume = settings.volume ?? hostSettings.volume
        hostSettings.playing = settings.playing ?? hostSettings.playing
        run(.host(settings))
    }

    public func setSettings(_ settings: [String: Any]) {
        run(.setProperties(JSONValue(any: settings)))
        flush()
    }

    /// The size of what the scene is shown in, in points, and pixels to a point.
    public func setViewSize(_ size: CGSize, scale: CGFloat) {
        guard size != self.size || scale != self.scale else { return }
        self.size = size
        self.scale = scale
        applySize()
        placeCanvas()
        run(.windowEvent("resize", .object([:])))
    }

    /// Where a point of the view, in points from the top left, is shown now that the layer may
    /// turn what it holds (`sublayerTransform`, as the editor turns a flat scene into a card):
    /// worked out by Core Animation itself, the way it draws it.
    public func shownPoint(_ point: CGPoint) -> CGPoint {
        // A layer counts from the bottom; the canvas lies in the layer at its frame.
        let inLayer = CGPoint(x: point.x, y: size.height - point.y)
        let inCanvas = CGPoint(x: inLayer.x - metalLayer.frame.minX, y: inLayer.y - metalLayer.frame.minY)
        let shown = layer.convert(inCanvas, from: metalLayer)
        return CGPoint(x: shown.x, y: size.height - shown.y)
    }

    /// Where the whole canvas is in the view, in points from the top left; parts of it may be
    /// cut off. As the scene player works it out for the pointer (`shownAt`).
    private func canvasFrame(canvas: CGSize, in size: CGSize? = nil) -> CGRect {
        let size = size ?? self.size
        guard canvas.width > 0, canvas.height > 0 else { return CGRect(origin: .zero, size: size) }
        if fit == "fill" { return CGRect(origin: .zero, size: size) }
        let by = fit == "contain" ? min(size.width / canvas.width, size.height / canvas.height)
                                  : max(size.width / canvas.width, size.height / canvas.height)
        let width = canvas.width * by, height = canvas.height * by
        return CGRect(x: (size.width - width) * position / 100, y: (size.height - height) * position / 100, width: width, height: height)
    }

    private func placeCanvas() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.frame.size = size
        var frame = canvasFrame(canvas: metalLayer.drawableSize)
        // A layer counts from the bottom.
        frame.origin.y = size.height - frame.maxY
        metalLayer.frame = frame
        metalLayer.contentsScale = scale
        for mirror in mirrors { place(mirror) }
        CATransaction.commit()
        gl.refreshMirrors()
    }

    // MARK: Other screens

    /// A screen that shows the scene as this one draws it: its view's layer, and its size.
    private final class Mirror {
        let layer = CALayer()
        let metal = CAMetalLayer()
        var visible = true
        var size = CGSize(width: 1, height: 1)
    }
    private var mirrors: [Mirror] = []

    private func updateMirrors() {
        gl.mirrors = mirrors.compactMap { $0.visible ? $0.metal : nil }
    }

    /// A covered display keeps its last picture while another display continues playing.
    public func setMirrorVisible(_ layer: CALayer, _ visible: Bool) {
        guard let mirror = mirrors.first(where: { $0.layer === layer }), mirror.visible != visible else { return }
        mirror.visible = visible
        updateMirrors()
        if visible { gl.refreshMirrors() }
    }

    /// A layer for another screen's view that shows this scene, drawn once for both: each
    /// frame is copied there as it is, and laid in that view as it is laid in this one.
    public func makeMirror() -> CALayer {
        let mirror = Mirror()
        mirror.layer.masksToBounds = true
        mirror.layer.isOpaque = true
        mirror.layer.backgroundColor = layer.backgroundColor
        mirror.metal.device = gl.device
        mirror.metal.pixelFormat = metalLayer.pixelFormat
        mirror.metal.framebufferOnly = false
        mirror.metal.contentsGravity = .resize
        mirror.metal.isOpaque = true
        mirror.layer.addSublayer(mirror.metal)
        mirrors.append(mirror)
        updateMirrors()
        place(mirror)
        gl.refreshMirrors()
        return mirror.layer
    }

    public func setMirrorSize(_ layer: CALayer, _ size: CGSize, scale: CGFloat) {
        guard let mirror = mirrors.first(where: { $0.layer === layer }) else { return }
        mirror.size = size
        mirror.metal.contentsScale = scale
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        place(mirror)
        CATransaction.commit()
        gl.refreshMirrors()
    }

    // MARK: The editor

    /// Called each time the scene has been played anew and can say what it has.
    public var onEngineStarted: (() -> Void)?

    /// Tells the scene its settings and what the editor changed of it.
    public func editorUpdate(settings: [String: Any]?, changes: [String: Any]) {
        run(.editorUpdate(settings: settings.map { JSONValue(any: $0) }, changes: JSONValue(any: changes)))
    }

    /// The scene file as the editor has just written it.
    public func setSceneFile(_ text: String) {
        run(.setSceneFile(WallpaperEngineSceneReading.read(["scene.json": text])["scene.json"] ?? text))
    }

    /// Other files as the editor has just written them, by the names the player knows them by.
    public func setFiles(_ files: [String: String]) { run(.setFiles(files.merging(WallpaperEngineSceneReading.read(files)) { $1 })) }

    /// The scene's files laid out anew: read again, and the scene played anew.
    public func reloadFiles() {
        guard giveSceneData() else { return }
        run(.replay)
    }

    /// The scene's table, read as data and handed to the player as an object; false, with a
    /// note, when there is none or it is of a format the app does not read.
    private func giveSceneData() -> Bool {
        let data: Data
        switch WallpaperEngineSceneData.read(scene: folder) {
        case .success(let read): data = read
        case .failure(let problem):
            note("the scene's table cannot be played: \(problem) (\(folder.path))")
            return false
        }
        var text = data
        text.append(0)
        let parsed: JSValueRef? = text.withUnsafeBytes { bytes in
            let string = JSStringCreateWithUTF8CString(bytes.bindMemory(to: CChar.self).baseAddress)
            defer { JSStringRelease(string) }
            return JSValueMakeFromJSONString(context.jsGlobalContextRef, string)
        }
        guard let parsed, let value = JSValue(jsValueRef: parsed, in: context), value.isObject else {
            note("the scene's table does not read (\(folder.path))")
            return false
        }
        context.globalObject.setObject(value, forKeyedSubscript: PlayerEnvironment.scene as NSString)
        // The scene's JSON files as the app reads them, over those written.
        if let read = WallpaperEngineSceneReading.readTable(data) {
            context.evaluateScript(WallpaperEngineSceneReading.script(putting: read))
        }
        return true
    }

    /// One of the player's questions (`PlayerQuery`), and its answer; nil for none.
    public func ask<Answer>(_ query: PlayerQuery<Answer>) -> Answer? {
        query.answer(run(query.call)?.toString())
    }

    /// Has the scene's animations show a moment, in seconds, also while the scene is paused; with
    /// nil they go on as they were.
    public func showAnimations(at seconds: Double?) {
        _ = ask(.seek(seconds))
        showNow()
    }

    /// The scene's moment, in seconds.
    public var sceneTime: Double {
        ask(.time) ?? 0
    }

    /// Holds the scene's time where it is, or lets it play on.
    public func holdClock(_ held: Bool) {
        _ = ask(.holdClock(held))
    }

    /// Takes the scene on to a moment and shows it; false for one gone by, which only playing
    /// the scene anew from its start comes back to.
    public func goTo(seconds: Double) -> Bool {
        let went = ask(.goTo(seconds)) == true
        showNow()
        return went
    }

    /// One of the player's questions, with the scene drawn anew at once, also while it is paused.
    @discardableResult
    public func askAndShow<Answer>(_ query: PlayerQuery<Answer>) -> Answer? {
        let answer = ask(query)
        showNow()
        return answer
    }

    /// A frame drawn and shown at once, whether the scene plays or not.
    private func showNow() {
        frameWanted = false
        lastFrameTime = CACurrentMediaTime()
        run(.frame((lastFrameTime - started) * 1000))
        gl.present()
        if !frameWanted { updateClock() }
    }

    /// Gives a texture of the scene new pixels, four bytes each, and shows them at once, also
    /// while the scene is paused. False while the scene has no such texture yet.
    @discardableResult
    public func paintTexture(_ name: String, width: Int, byteCount size: Int, write: (UnsafeMutablePointer<UInt8>) -> Void) -> Bool {
        if paintPixels.size != size {
            paintPixels.memory?.deallocate()
            paintPixels = (UnsafeMutableRawPointer.allocate(byteCount: size, alignment: 4), size, nil)
            let array = JSObjectMakeTypedArrayWithBytesNoCopy(context.jsGlobalContextRef, kJSTypedArrayTypeUint8Array, paintPixels.memory,
                                                              size, nil, nil, nil)
            paintPixels.array = array.map { JSValue(jsValueRef: $0, in: context) }
        }
        guard let memory = paintPixels.memory?.assumingMemoryBound(to: UInt8.self), let array = paintPixels.array else { return false }
        write(memory)
        let query = PlayerQuery<Bool>.paintTexture(name, width: width)
        let call = query.call
        guard query.answer(self.call(call.path, call.arguments.map(\.any) + [array])?.toString()) == true else { return false }
        showNow()
        return true
    }

    /// Frames copied to other screens so far.
    public var mirroredFrames: Int { gl.mirroredFrames }

    public func removeMirror(_ layer: CALayer) {
        mirrors.removeAll { $0.layer === layer }
        updateMirrors()
    }

    private func place(_ mirror: Mirror) {
        mirror.layer.frame.size = mirror.size
        mirror.layer.backgroundColor = layer.backgroundColor
        mirror.metal.drawableSize = metalLayer.drawableSize
        var frame = canvasFrame(canvas: metalLayer.drawableSize, in: mirror.size)
        frame.origin.y = mirror.size.height - frame.maxY
        mirror.metal.frame = frame
    }

    private func applySize() {
        let object = JSValue(object: ["width": Double(size.width), "height": Double(size.height), "ratio": Double(scale)], in: context)
        context.setObject(object, forKeyedSubscript: PlayerEnvironment.size as NSString)
    }

    /// The pointer over the scene, in points from the top left: `kind` is move, down, up or leave.
    public func pointer(_ kind: String, x: Double, y: Double) {
        let name = kind == "leave" ? "pointerleave" : "pointer" + kind
        run(.windowEvent(name, .object(["clientX": .number(x), "clientY": .number(y), "button": .number(0),
                                        "buttons": .number(kind == "down" ? 1 : 0)])))
    }

    /// Tells the scene's scripts something the app has for them: the sound's levels, what music
    /// plays, and the rest of `PlayerCommand`.
    public func send(_ command: PlayerCommand) {
        run(command)
    }

    /// What the player says of itself, as JSON.
    public var report: String {
        ask(.report) ?? ""
    }

    /// Runs a script in the scene's context: for the test host only.
    @_spi(Testing)
    public func evaluate(_ script: String) -> String? {
        context.evaluateScript(script)?.toString()
    }

    /// A command, as a call of the function it names, or else as its script.
    @discardableResult
    private func run(_ command: PlayerCommand) -> JSValue? {
        guard let call = command.call else { return context.evaluateScript(command.script) }
        return run(call)
    }

    @discardableResult
    private func run(_ call: PlayerCall) -> JSValue? {
        self.call(call.path, call.arguments.map(\.any))
    }

    /// Calls a function of the page's, if there is one by that name — a path of names.
    @discardableResult
    private func call(_ path: [String], _ arguments: [Any] = []) -> JSValue? {
        var target: JSValue? = context.globalObject
        var owner: JSValue? = nil
        for name in path {
            owner = target
            target = target?.objectForKeyedSubscript(name)
            if target == nil || target!.isUndefined || target!.isNull { return nil }
        }
        guard let function = target, function.isObject else { return nil }
        if let owner, path.count > 1 { return function.invokeMethod("call", withArguments: [owner] + arguments) }
        return function.call(withArguments: arguments)
    }

    // MARK: Frames

    @_spi(Testing)
    public var frameClockActive: Bool { clock?.isValid == true }

    /// Keep the timer's cadence through consecutive animation frames. When the scene
    /// settles, the next requestAnimationFrame (e.g. from a pointer event) wakes it.
    private func updateClock() {
        guard running, frameWanted, playing || !hasShownItself else {
            clock?.invalidate()
            clock = nil
            return
        }
        let rate = frameRate > 0 ? Double(frameRate) : Double(max(30, screenRate))
        guard clock?.timeInterval != 1 / rate else { return }
        clock?.invalidate()
        // Bursts of pointer events can wake an otherwise idle scene more often than its FPS cap.
        let delay = max(0, lastFrameTime + 1 / rate - CACurrentMediaTime())
        let timer = Timer(fire: Date(timeIntervalSinceNow: delay), interval: 1 / rate, repeats: true) { [weak self] _ in self?.tick() }
        timer.tolerance = 0.002
        RunLoop.main.add(timer, forMode: .common)
        clock = timer
    }

    /// A frame: only if the player asked for one; a scene in which nothing moves costs nothing.
    private func tick() {
        guard frameWanted, playing || !hasShownItself else {
            updateClock()
            return
        }
        let now = (CACurrentMediaTime() - started) * 1000
        showNow()
        if measuresFrames { frameTimes.append((CACurrentMediaTime() - started) * 1000 - now) }
        // Shown once its pictures are all there, or after a few seconds whatever came: a scene
        // drawn while they arrive shows black, and its water ripples on what was not yet there.
        if !toldFirstFrame, CACurrentMediaTime() - started > 4 || (ask(.loading) ?? 0) == 0 {
            toldFirstFrame = true
            onFirstFrame?()
        }
    }

    /// Whether the scene has been on the screen a while: long enough for its pictures to come.
    private var hasShownItself: Bool {
        gl.framesShown > 0 && CACurrentMediaTime() - started > 1.5
    }

    private func flush() {
        run(.flush)
    }

    /// A picture of what the view shows now. A scene in which nothing moves is not drawn again
    /// for it: the screen keeps its last frame, and that is what is taken.
    public func snapshot() -> CGImage? {
        if frameWanted { tick() }
        gl.finish()
        guard let screen = gl.shown else { return nil }
        let width = screen.width, height = screen.height
        let descriptor = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: screen.pixelFormat, width: width, height: height, mipmapped: false)
        descriptor.storageMode = .shared
        guard let copy = gl.device.makeTexture(descriptor: descriptor), let commands = gl.queue.makeCommandBuffer(),
              let blit = commands.makeBlitCommandEncoder() else { return nil }
        blit.copy(from: screen, to: copy)
        blit.endEncoding()
        commands.commit()
        commands.waitUntilCompleted()
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        copy.getBytes(&bytes, bytesPerRow: width * 4, from: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0)
        // The screen's picture has its rows from the top, as a CGImage has.
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let picture = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                                    provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        // Placed in the view as the screen shows it.
        let viewWidth = Int((size.width * scale).rounded()), viewHeight = Int((size.height * scale).rounded())
        guard let shown = CGContext(data: nil, width: viewWidth, height: viewHeight, bitsPerComponent: 8, bytesPerRow: viewWidth * 4,
                                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return picture }
        shown.setFillColor(CGColor(gray: 0, alpha: 1))
        shown.fill(CGRect(x: 0, y: 0, width: viewWidth, height: viewHeight))
        shown.interpolationQuality = .high
        let frame = canvasFrame(canvas: CGSize(width: width, height: height))
        shown.draw(picture, in: CGRect(x: frame.minX * scale, y: (size.height - frame.maxY) * scale, width: frame.width * scale, height: frame.height * scale))
        return shown.makeImage() ?? picture
    }

    // MARK: The page's side

    private func installNative() {
        let native = JSValue(newObjectIn: context)!
        func define(_ name: String, _ block: Any) {
            native.setObject(block, forKeyedSubscript: name as NSString)
        }
        let contextRef = context.jsGlobalContextRef!

        // WebGL
        let run: @convention(block) (JSValue, Int, JSValue) -> Void = { [weak self] stream, length, payloads in
            guard let self else { return }
            guard let pointer = Self.bytes(of: stream, in: contextRef) else { return }
            let doubles = UnsafeBufferPointer(start: pointer.assumingMemoryBound(to: Double.self), count: length)
            self.gl.run(doubles) { index in
                guard let value = payloads.atIndex(index), let raw = Self.bytes(of: value, in: contextRef) else { return nil }
                return Data(bytes: raw, count: Self.byteLength(of: value, in: contextRef))
            }
        }
        define("run", run)
        let link: @convention(block) (Int, String, String, JSValue) -> [String: Any] = { [weak self] id, vertex, fragment, attributes in
            guard let self else { return ["ok": false, "error": "gone"] }
            var bound: [String: Int] = [:]
            for (name, value) in (attributes.toDictionary() as? [String: NSNumber]) ?? [:] { bound[name] = value.intValue }
            let (program, error) = self.gl.link(id: id, vertex: vertex, fragment: fragment, attributes: bound)
            guard let program else {
                let said = Self.browserMessages(error ?? "", vertex: vertex, fragment: fragment)
                self.note("a shader does not translate: \(said.prefix(300))")
                return ["ok": false, "error": said]
            }
            return ["ok": true,
                    "uniforms": program.activeUniforms.map { ["name": $0.name, "type": $0.type, "size": $0.size] },
                    "names": program.uniformNames]
        }
        define("link", link)
        let checkShader: @convention(block) (Bool, String) -> String = { fragment, source in
            let log = ShaderCache.answer(["check", fragment ? "fragment" : "vertex", source]) {
                guard let log = shader_check(fragment ? 1 : 0, source) else { return "" }
                defer { free(log) }
                return String(cString: log)
            } ?? ""
            return log.isEmpty ? "" : Self.browserMessages(log, vertex: "", fragment: source)
        }
        define("checkShader", checkShader)
        let atob: @convention(block) (String) -> String = { text in
            guard let data = Data(base64Encoded: text, options: .ignoreUnknownCharacters) else { return "" }
            return String(data: data, encoding: .isoLatin1) ?? ""
        }
        define("atob", atob)
        let capture: @convention(block) (JSValue) -> Int = { [weak self] element in
            guard let self, let handle = element.objectForKeyedSubscript(PlayerEnvironment.handle)?.toNumber()?.intValue else { return 0 }
            let source: GLSource?
            if let canvas = self.canvases[handle] {
                source = .pixels(canvas.pixels(), width: canvas.width, height: canvas.height)
            } else if let item = self.media[handle] {
                switch item.kind {
                case .image: source = item.pixels.map { GLSource.pixels($0, width: item.pictureSize.0, height: item.pictureSize.1) }
                case .video: source = self.textureCache.flatMap(item.newFrame(cache:)).map(GLSource.video)
                case .audio: source = nil
                }
            } else {
                source = nil
            }
            guard let source else { return 0 }
            let id = self.nextHandle
            self.nextHandle += 1
            self.captured[id] = source
            return id
        }
        define("capture", capture)
        let readPixels: @convention(block) (Int, Int, Int, Int) -> JSValue = { [weak self] x, y, width, height in
            guard let self else { return JSValue(nullIn: JSContext.current()) }
            let data = self.gl.readPixels(x: x, y: y, width: width, height: height)
            return Self.typedArray(data, kind: kJSTypedArrayTypeUint8Array, in: self.context)
        }
        define("readPixels", readPixels)
        let setCanvasSize: @convention(block) (Int, Int) -> Void = { [weak self] width, height in
            self?.metalLayer.drawableSize = CGSize(width: max(1, width), height: max(1, height))
            self?.placeCanvas()
        }
        define("setCanvasSize", setCanvasSize)

        // 2D canvases
        let canvasMake: @convention(block) (Int, Int) -> Int = { [weak self] width, height in
            guard let self else { return 0 }
            let id = self.nextHandle
            self.nextHandle += 1
            self.canvases[id] = Canvas2D(width: width, height: height, fonts: self.fonts)
            return id
        }
        define("canvasMake", canvasMake)
        let canvasResize: @convention(block) (Int, Int, Int) -> Void = { [weak self] handle, width, height in
            self?.canvases[handle]?.resize(width: width, height: height)
        }
        define("canvasResize", canvasResize)
        let canvasSet: @convention(block) (Int, String, JSValue) -> Void = { [weak self] handle, name, value in
            self?.canvases[handle]?.set(name, value.toObject())
        }
        define("canvasSet", canvasSet)
        let canvasCall: @convention(block) (Int, String, JSValue) -> Void = { [weak self] handle, name, arguments in
            self?.canvases[handle]?.call(name, (arguments.toArray() ?? []) as [Any])
        }
        define("canvasCall", canvasCall)
        let canvasMeasure: @convention(block) (Int, String) -> [String: Double] = { [weak self] handle, text in
            self?.canvases[handle]?.measure(text) ?? ["width": 0]
        }
        define("canvasMeasure", canvasMeasure)
        let canvasRead: @convention(block) (Int, Int, Int, Int, Int) -> JSValue = { [weak self] handle, x, y, width, height in
            guard let self, let canvas = self.canvases[handle] else { return JSValue(nullIn: JSContext.current()) }
            return Self.typedArray(canvas.pixels(x: x, y: y, width: width, height: height), kind: kJSTypedArrayTypeUint8ClampedArray, in: self.context)
        }
        define("canvasRead", canvasRead)
        let gradientMake: @convention(block) (JSValue) -> Int = { points in
            Canvas2D.Gradient.make(((points.toArray() as? [NSNumber]) ?? []).map { CGFloat($0.doubleValue) })
        }
        define("gradientMake", gradientMake)
        let gradientStop: @convention(block) (Int, Double, String) -> Void = { id, offset, color in
            if let parsed = Canvas2D.color(color) { Canvas2D.Gradient.all[id]?.stops.append((CGFloat(offset), parsed)) }
        }
        define("gradientStop", gradientStop)

        // Media
        let mediaMake: @convention(block) (String) -> Int = { [weak self] kind in
            guard let self else { return 0 }
            let id = self.nextHandle
            self.nextHandle += 1
            let element = MediaElement(kind: MediaElement.Kind(rawValue: kind) ?? .image, handle: id, folder: self.folder)
            element.videoFiles = self.videoFiles
            if !self.playing { element.call("suspend") }
            element.event = { [weak self] type in
                self?.run(.mediaEvent(id, type))
            }
            self.media[id] = element
            return id
        }
        define("mediaMake", mediaMake)
        let mediaSet: @convention(block) (Int, String, JSValue) -> Void = { [weak self] handle, name, value in
            self?.media[handle]?.set(name, value.toObject())
        }
        define("mediaSet", mediaSet)
        let mediaGet: @convention(block) (Int, String) -> Any = { [weak self] handle, name in
            self?.media[handle]?.get(name) ?? NSNull()
        }
        define("mediaGet", mediaGet)
        let mediaCall: @convention(block) (Int, String) -> Void = { [weak self] handle, name in
            self?.media[handle]?.call(name)
            if name == "remove" { self?.media[handle] = nil }
        }
        define("mediaCall", mediaCall)
        let fontLoad: @convention(block) (String, String) -> Bool = { [weak self] family, path in
            guard let self else { return false }
            let url = path.hasPrefix("/") ? URL(fileURLWithPath: path) : self.folder.appendingPathComponent(path)
            return self.fonts.load(url, as: family)
        }
        define("fontLoad", fontLoad)
        let stockFont: @convention(block) (String, String) -> Bool = { [weak self] family, name in
            guard let self, let url = self.stockFonts[name] else { return false }
            return self.fonts.load(url, as: family)
        }
        define("stockFont", stockFont)

        // Time
        let timer: @convention(block) (Int, Double, Bool) -> Void = { [weak self] id, delay, repeats in
            guard let self else { return }
            let made = Timer(timeInterval: max(0.001, delay / 1000), repeats: repeats) { [weak self] fired in
                guard let self else { return }
                if !repeats { self.timers[id] = nil }
                self.run(.timer(id))
                if !repeats { fired.invalidate() }
            }
            RunLoop.main.add(made, forMode: .common)
            self.timers[id] = made
        }
        define("timer", timer)
        let cancelTimer: @convention(block) (Int) -> Void = { [weak self] id in
            self?.timers.removeValue(forKey: id)?.invalidate()
        }
        define("cancelTimer", cancelTimer)
        let wantFrame: @convention(block) () -> Void = { [weak self] in
            guard let self else { return }
            self.frameWanted = true
            if self.clock == nil { self.updateClock() }
        }
        define(PlayerEvent.wantFrame.rawValue, wantFrame)
        let now: @convention(block) () -> Double = { [weak self] in ((CACurrentMediaTime() - (self?.started ?? 0)) * 1000) }
        define("now", now)
        let log: @convention(block) (String, String) -> Void = { [weak self] level, text in
            if level == "error" || level == "warn" { self?.note("\(level): \(text.prefix(300))") }
        }
        define("log", log)
        let listens: @convention(block) (Bool) -> Void = { [weak self] on in
            guard let self, self.listensToSound != on else { return }
            self.listensToSound = on
            self.onListensToSound?(on)
        }
        define(PlayerEvent.listensToSound.rawValue, listens)
        let listensToMedia: @convention(block) (Bool) -> Void = { [weak self] on in
            guard let self, self.listensToMedia != on else { return }
            self.listensToMedia = on
            self.onListensToMedia?(on)
        }
        define(PlayerEvent.listensToMedia.rawValue, listensToMedia)
        let engineStarted: @convention(block) () -> Void = { [weak self] in
            DispatchQueue.main.async { self?.onEngineStarted?() }
        }
        define(PlayerEvent.engineStarted.rawValue, engineStarted)
        context.setObject(native, forKeyedSubscript: PlayerEnvironment.native as NSString)
    }

    // MARK: What the compiler says

    /// glslang's messages in the words browsers use, which the scene player knows how to mend
    /// shaders by: the same complaints, said a little differently.
    static func browserMessages(_ log: String, vertex: String, fragment: String) -> String {
        var lines: [String] = []
        let all = log.components(separatedBy: "\n")
        var index = 0
        while index < all.count {
            var line = all[index].replacingOccurrences(of: "' :  ", with: "' : ")
            line = line.replacingOccurrences(of: "wrong operand types: no operation", with: "wrong operand types - no operation")
            if let match = line.range(of: #"l-value required "(\w+)" \(can't modify shader input\)"#, options: .regularExpression) {
                let name = line[match].split(separator: "\"")[1]
                line.replaceSubrange(match, with: "l-value required (can't modify an input \"\(name)\")")
            }
            // "Types must match:" and the two declarations on the lines after it.
            if line.contains("Types must match"), index + 1 < all.count {
                let declared = all[index + 1]
                // A setting: "name: " uniform …" in stage vertex versus …".
                if let named = declared.range(of: #"^\s*(\w+):\s*""#, options: .regularExpression) {
                    let name = declared[named].trimmingCharacters(in: CharacterSet(charactersIn: " :\"\t"))
                    let kind = declared.contains(" uniform ") ? "uniform" : "varying"
                    line = "ERROR: Types of \(kind) '\(name)' differ between VERTEX and FRAGMENT shaders"
                } else if let quote = declared.range(of: #"" [^"]*""#, options: .regularExpression) {
                    let words = declared[quote].trimmingCharacters(in: CharacterSet(charactersIn: "\" ")).split(separator: " ")
                    if let name = words.last {
                        let isUniform = (vertex + fragment).range(of: #"uniform\s+(\w+\s+)*\w+\s+"# + name + #"\b"#, options: .regularExpression) != nil
                        line = "ERROR: Types of \(isUniform ? "uniform" : "varying") '\(name)' differ between VERTEX and FRAGMENT shaders"
                    }
                }
            }
            lines.append(line)
            index += 1
        }
        return lines.joined(separator: "\n")
    }

    // MARK: Typed arrays

    /// Where a typed array's bytes are: nil for anything else. Arrays made by `metalgl.js` start
    /// at the beginning of their buffers.
    static func bytes(of value: JSValue, in context: JSContextRef) -> UnsafeMutableRawPointer? {
        guard let object = JSValueToObject(context, value.jsValueRef, nil) else { return nil }
        guard JSValueGetTypedArrayType(context, value.jsValueRef, nil) != kJSTypedArrayTypeNone else { return nil }
        guard let base = JSObjectGetTypedArrayBytesPtr(context, object, nil) else { return nil }
        return base + JSObjectGetTypedArrayByteOffset(context, object, nil)
    }

    static func byteLength(of value: JSValue, in context: JSContextRef) -> Int {
        guard let object = JSValueToObject(context, value.jsValueRef, nil) else { return 0 }
        return JSObjectGetTypedArrayByteLength(context, object, nil)
    }

    static func typedArray(_ data: Data, kind: JSTypedArrayType, in context: JSContext) -> JSValue {
        let length = data.count
        let memory = malloc(max(1, length))!
        data.withUnsafeBytes { if length > 0 { memory.copyMemory(from: $0.baseAddress!, byteCount: length) } }
        let made = JSObjectMakeTypedArrayWithBytesNoCopy(context.jsGlobalContextRef, kind, memory, length, { bytes, _ in free(bytes) }, nil, nil)
        return JSValue(jsValueRef: made, in: context)
    }
}
