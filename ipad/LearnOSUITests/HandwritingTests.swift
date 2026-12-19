import XCTest

@MainActor
final class HandwritingTests: XCTestCase {
    @discardableResult
    func snapshot(_ title: String) -> XCUIScreenshot {
        let screen = XCUIScreen.main.screenshot()
        let preview = XCTAttachment(screenshot: screen)
        preview.name = title
        preview.lifetime = .keepAlways
        add(preview)
        return screen
    }

    // An intact PKDrawing can still be missing a rendered tile. Both arcs
    // must cross a narrow strip through their centers after the guide exits.
    private func checkArcVisibility(in app: XCUIApplication, from left: CGPoint, to right: CGPoint) throws {
        let image = try XCTUnwrap(snapshot("Intersecting arcs").image.cgImage)
        // The underlying screenshot can be portrait even in landscape. Sample
        // through the screen center along the long axis in either orientation.
        let size = CGSize(width: image.width, height: image.height)
        let scale = max(size.width, size.height) / app.frame.width
        let reach = max(abs(left.x - app.frame.midX), abs(right.x - app.frame.midX)) + 12
        let span = size.width > size.height ? CGSize(width: 2 * reach, height: 16)
                                            : CGSize(width: 16, height: 2 * reach)
        let strip = CGRect(x: (size.width - span.width * scale) / 2, y: (size.height - span.height * scale) / 2,
                           width: span.width * scale, height: span.height * scale)
        let crop = try XCTUnwrap(image.cropping(to: strip))
        let width = crop.width, height = crop.height
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height,
            bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue))
        context.draw(crop, in: CGRect(x: 0, y: 0, width: width, height: height))
        try withExtendedLifetime(context) {
            let pixels = try XCTUnwrap(context.data).assumingMemoryBound(to: UInt8.self)
            let offsets = stride(from: 0, to: width * height * 4, by: 4)
            XCTAssertTrue(offsets.contains { Int(pixels[$0]) - Int(pixels[$0 + 2]) > 60 }, "红弧中段缺失")
            XCTAssertTrue(offsets.contains { Int(pixels[$0 + 2]) - Int(pixels[$0]) > 60 }, "蓝弧中段缺失")
        }
    }

    func testAssistantSketchAttachment() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let app = XCUIApplication()
        app.launchArguments = ["-server", "http://127.0.0.1:31987/", "-AppleLanguages", "(zh-Hans)"]
        app.launch()
        let web = app.webViews.firstMatch
        let assistant = web.buttons["AI 助手"].firstMatch
        XCTAssertTrue(assistant.waitForExistence(timeout: 60))
        assistant.tap()
        let sketch = web.buttons["添加速绘图片"]
        XCTAssertTrue(sketch.wait(for: \.isEnabled, toEqual: true, timeout: 10))
        sketch.tap()
        let finger = app.buttons["sketch.finger"]
        let close = app.buttons["sketch.close"]
        let attach = app.buttons["添加到附件"]
        let pencil = app.buttons["铅笔"].firstMatch
        XCTAssertTrue(pencil.waitForExistence(timeout: 10))
        pencil.tap()
        XCTAssertTrue(pencil.wait(for: \.isSelected, toEqual: true, timeout: 5))
        finger.tap()
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.5))
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 100, dy: 60)))
        XCTAssertTrue(attach.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        snapshot("Full screen sketch")
        close.tap()
        let resume = app.alerts.buttons["继续编辑"]
        XCTAssertTrue(resume.waitForExistence(timeout: 5))
        resume.tap()
        XCTAssertTrue(pencil.waitForExistence(timeout: 5))
        attach.tap()
        XCTAssertTrue(finger.waitForNonExistence(timeout: 5))
        let preview = web.buttons["预览 速绘.png"]
        XCTAssertTrue(preview.waitForExistence(timeout: 10))
        preview.tap()
        snapshot("Sketch attachment")
        web.buttons["关闭"].firstMatch.tap()
        sketch.tap()
        XCTAssertTrue(finger.waitForExistence(timeout: 5))
        XCTAssertFalse(attach.isEnabled)
        finger.tap()
        let geometry = app.buttons["ink.draft.shape"]
        geometry.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "圆规")).firstMatch.tap()
        app.buttons["红色"].firstMatch.tap()
        let other = start.withOffset(CGVector(dx: 140, dy: 0))
        start.press(forDuration: 0.15, thenDragTo: other)
        // Changing the system palette must not let freehand drawing capture
        // the compass measurement or its next pivot.
        XCTAssertFalse(attach.isEnabled)
        let nib = app.buttons["单线笔"].firstMatch
        if !nib.isSelected { nib.tap() }
        nib.tap()
        let weight = app.buttons.matching(NSPredicate(format: "label == '字重' AND value == '粗体'")).firstMatch
        XCTAssertTrue(weight.waitForExistence(timeout: 5))
        weight.tap()
        start.tap()
        app.buttons["蓝色"].firstMatch.tap()
        XCTAssertFalse(attach.isEnabled)
        other.tap()
        XCTAssertFalse(attach.isEnabled)
        let top = other.withOffset(CGVector(dx: -70, dy: -121))
        top.press(forDuration: 0.15, thenDragTo: other.withOffset(CGVector(dx: -70, dy: 121)))
        XCTAssertTrue(attach.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        snapshot("Compass")
        app.buttons["红色"].firstMatch.tap()
        start.tap()
        let second = start.withOffset(CGVector(dx: 55, dy: -140))
        second.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 55, dy: 140)))
        XCTAssertTrue(geometry.isSelected)
        app.buttons["橡皮擦"].firstMatch.tap()
        XCTAssertFalse(geometry.isSelected)
        try checkArcVisibility(in: app, from: start.screenPoint, to: other.screenPoint)
        app.buttons["撤销"].firstMatch.tap()
        XCTAssertTrue(attach.isEnabled)
        app.buttons["撤销"].firstMatch.tap()
        XCTAssertTrue(attach.wait(for: \.isEnabled, toEqual: false, timeout: 5))
        close.tap()
        XCTAssertTrue(finger.waitForNonExistence(timeout: 5))
        web.buttons["移除 速绘.png"].tap()
    }

    // Run against the isolated sample database in docs/ipad.md.
    func testPencilKitRoundTrip() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        app.launchArguments = ["-server", "http://127.0.0.1:31987/", "-AppleLanguages", "(zh-Hans)"]
        app.launch()
        let web = app.webViews.firstMatch
        let sample = web.buttons["试做一道例题"]
        XCTAssertTrue(sample.waitForExistence(timeout: 75), "请先启动空白的本地测试库")
        web.buttons["主题"].firstMatch.tap()
        web.buttons["深色"].firstMatch.tap()
        sample.tap()
        let touch = app.buttons["ink.draft.finger"]
        XCTAssertTrue(touch.waitForExistence(timeout: 12))
        let header = web.buttons["今天"].firstMatch
        let before = header.frame
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.3))
        top.press(forDuration: 0.1, thenDragTo: top.withOffset(CGVector(dx: 0, dy: 230)),
                  withVelocity: .slow, thenHoldForDuration: 2)
        XCTAssertEqual(header.frame.minY, before.minY, accuracy: 1)
        let pen = app.buttons["ink.draft.pen"]
        if !pen.isSelected { pen.tap() }
        pen.tap()
        let thick = app.buttons["粗"].firstMatch
        XCTAssertTrue(thick.waitForExistence(timeout: 5))
        snapshot("Brush settings")
        thick.tap()
        app.buttons["ink.draft.color"].tap()
        app.buttons["蓝色"].firstMatch.tap()
        let fullPage = web.frame
        let submit = web.buttons["提交答案"].firstMatch
        let originalSubmit = submit.frame
        let paper = app.descendants(matching: .any)["ink.draft.surface"].firstMatch
        let originalPaper = paper.frame
        app.buttons["ink.draft.more"].tap()
        app.buttons["系统绘图工具"].tap()
        let toggle = app.buttons["ink.draft.picker"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        let palette = app.otherElements["Drawing-Palette"].firstMatch
        let handle = app.otherElements["工具调板控制柄"].firstMatch
        XCTAssertTrue(palette.waitForExistence(timeout: 5))
        if !handle.exists { palette.tap() }
        func dragPalette(_ x: CGFloat, _ y: CGFloat) {
            // At the very top, the window manager intercepts handle drags.
            let frame = palette.frame
            let source = frame.width > frame.height && frame.midY < fullPage.midY
                ? palette.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))
                : handle.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            source.press(forDuration: 0.18, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)),
                         withVelocity: .slow, thenHoldForDuration: 0.25)
        }

        for (name, x, y) in [("Dock right", 0.97, 0.5), ("Dock left", 0.03, 0.5),
                             ("Dock top", 0.5, 0.05), ("Minimized", 0.95, 0.93)] {
            dragPalette(x, y)
            XCTAssertTrue(submit.wait(for: \.frame, toEqual: originalSubmit, timeout: 5))
            XCTAssertEqual(web.frame, fullPage)
            XCTAssertEqual(paper.frame, originalPaper)
            snapshot(name)
        }
        palette.tap()
        dragPalette(0.5, 0.95)
        XCTAssertLessThanOrEqual(submit.frame.maxY, palette.frame.minY)
        XCTAssertEqual(paper.frame, originalPaper)
        XCTAssertEqual(web.frame, fullPage)
        XCTAssertTrue(submit.isHittable)
        snapshot("Submit with palette")
        submit.tap()
        let close = app.buttons["notice.close"]
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        XCTAssertTrue(submit.wait(for: \.frame, toEqual: originalSubmit, timeout: 5))
        snapshot("Notice")
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
        XCTAssertTrue(pen.waitForExistence(timeout: 5))
        touch.tap()
        app.buttons["ink.draft.shape"].tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "线段")).firstMatch.tap()
        pen.tap()
        XCTAssertTrue(thick.waitForExistence(timeout: 5))
        thick.tap()
        app.buttons["ink.draft.color"].tap()
        app.buttons["红色"].firstMatch.tap()
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.66, dy: 0.43))
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 150, dy: 0)))
        let replay = web.buttons["回放草稿纸"]
        XCTAssertTrue(replay.wait(for: \.isEnabled, toEqual: true, timeout: 10))
        app.buttons["ink.draft.shape"].tap()
        app.buttons["自由书写"].firstMatch.tap()
        let second = start.withOffset(CGVector(dx: 0, dy: 75))
        second.press(forDuration: 0.15, thenDragTo: second.withOffset(CGVector(dx: 40, dy: 30)))
        snapshot("Inline")
        // Navigation must flush the native layer even without a Done button.
        header.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 10))
        XCTAssertTrue(web.wait(for: \.frame, toEqual: fullPage, timeout: 5))
        web.buttons["新建练习"].firstMatch.tap()
        let topic = web.descendants(matching: .any)["知识点"].firstMatch
        XCTAssertTrue(topic.waitForExistence(timeout: 5))
        topic.tap()
        snapshot("Input")
        app.terminate()
        app.launch()
        let learning = web.buttons["学习"]
        XCTAssertTrue(learning.waitForExistence(timeout: 60))
        learning.tap()
        // Both Today and Learning can offer the same unfinished practice.
        XCTAssertTrue(web.buttons["智能练习"].waitForExistence(timeout: 10))
        web.buttons["继续练习"].tap()
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        XCTAssertTrue(replay.isEnabled)
        touch.tap()
        app.buttons["ink.draft.eraser"].tap()
        let center = start.withOffset(CGVector(dx: 75, dy: -35))
        center.press(forDuration: 0.15, thenDragTo: center.withOffset(CGVector(dx: 0, dy: 70)))
        XCTAssertTrue(app.buttons["ink.draft.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 6))
        snapshot("Erased")
        pen.tap()
        replay.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 8))
        snapshot("Replay")
        web.buttons["结束回放"].tap()
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        markQuestion(in: app)
        // Move past the old right edge with the default finger gesture,
        // then enable finger writing to simulate the next Pencil stroke.
        let right = app.coordinate(withNormalizedOffset: CGVector(dx: 0.89, dy: 0.55))
        let left = app.coordinate(withNormalizedOffset: CGVector(dx: 0.65, dy: 0.55))
        right.press(forDuration: 0.1, thenDragTo: left, withVelocity: .slow, thenHoldForDuration: 0.35)
        touch.tap()
        right.press(forDuration: 0.15, thenDragTo: right.withOffset(CGVector(dx: 55, dy: 35)))
        XCTAssertTrue(app.buttons["ink.draft.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        snapshot("Extended")
        web.buttons["添加草稿纸"].tap()
        XCTAssertTrue(web.buttons["上一页"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        web.buttons["上一页"].tap()
        XCTAssertTrue(web.buttons["下一页"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        snapshot("Restored")
        left.press(forDuration: 0.1, thenDragTo: right, withVelocity: .slow, thenHoldForDuration: 0.35)
        left.press(forDuration: 0.1, thenDragTo: right, withVelocity: .slow, thenHoldForDuration: 0.35)
        touch.tap()
        left.press(forDuration: 0.15, thenDragTo: left.withOffset(CGVector(dx: 40, dy: 20)))
        XCTAssertTrue(app.buttons["ink.draft.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        snapshot("Left")
        replay.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 8))
        snapshot("WideReplay")
        header.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 10))
    }

    private func markQuestion(in app: XCUIApplication, color: String? = nil) {
        let web = app.webViews.firstMatch
        web.descendants(matching: .any)["圈画"].firstMatch.tap()
        XCTAssertTrue(app.buttons["ink.question.finger"].waitForExistence(timeout: 8))
        if let color {
            app.buttons["ink.question.color"].tap()
            app.buttons[color].firstMatch.tap()
        }
        app.buttons["ink.question.finger"].tap()
        let mark = app.coordinate(withNormalizedOffset: CGVector(dx: 0.18, dy: 0.34))
        mark.press(forDuration: 0.15, thenDragTo: mark.withOffset(CGVector(dx: 90, dy: 15)))
        XCTAssertTrue(app.buttons["ink.question.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        snapshot("Question")
        web.descendants(matching: .any)["完成圈画"].firstMatch.tap()
        XCTAssertTrue(app.buttons["ink.question.finger"].waitForNonExistence(timeout: 8))
    }

    // WebKit exposes buttons with aria-pressed as switches.
    private func checkSelected(_ choice: XCUIElement) {
        let selected = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == '1' OR value == 1"), object: choice)
        wait(for: [selected], timeout: 5)
    }

    private func checkOption(_ code: String, in web: XCUIElement, tap: Bool) {
        let choice = web.switches.matching(NSPredicate(format: "label BEGINSWITH %@", code + " ")).firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 5))
        if tap { choice.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
        checkSelected(choice)
    }

    private func checkReadingSize(in web: XCUIElement, surface: XCUIElement) {
        let controls = web.descendants(matching: .any)
        let reading = controls["题目阅读大小"].firstMatch
        let option = web.switches.matching(NSPredicate(format: "label BEGINSWITH 'D '")).firstMatch
        let original = option.frame.height
        let toolbar = reading.frame
        surface.pinch(withScale: 1.6, velocity: 2)
        XCTAssertGreaterThan(option.frame.height, original)
        XCTAssertEqual(reading.frame, toolbar)

        // A reading preference clears the temporary pinch and reflows the page.
        reading.tap()
        controls["130%"].firstMatch.tap()
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        let enlarged = option.frame.height
        XCTAssertGreaterThan(enlarged, original)

        // Use the zoom stepper so the same magnification runs on every iPad.
        // Tap an actual answer through the transformed PencilKit overlay.
        reading.tap()
        web.buttons["放大局部"].firstMatch.tap()
        web.buttons["关闭"].firstMatch.tap()
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(option.frame.height, enlarged)
        checkOption("D", in: web, tap: true)
        snapshot("Answer while zoomed")
        reading.tap()
        controls["实际大小"].firstMatch.tap()
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
    }

    private func customizeDraft(in app: XCUIApplication) {
        let pen = app.buttons["ink.draft.pen"]
        if !pen.isSelected { pen.tap() }
        let color = app.buttons["ink.draft.color"]
        for setting in ["单线笔", "蓝色", "粗"] {
            color.tap()
            app.buttons[setting].firstMatch.tap()
        }
        color.tap()
        // The simulator can retain a pin from an interrupted run.
        let unpin = app.buttons["取消固定常用笔"]
        if unpin.exists {
            unpin.tap()
            color.tap()
        }
        app.buttons["固定为常用笔"].tap()
        XCTAssertTrue(app.buttons["ink.draft.favorite1"].waitForExistence(timeout: 5))
        app.buttons["ink.draft.more"].tap()
        app.buttons["自定义工具栏"].tap()
        let marker = app.buttons["ink.toolbar.toggle.marker"]
        XCTAssertTrue(marker.waitForExistence(timeout: 5))
        if marker.label.hasPrefix("隐藏") { marker.tap() }
        app.buttons["ink.toolbar.done"].tap()
        let web = app.webViews.firstMatch
        web.descendants(matching: .any)["草稿纸背景"].firstMatch.tap()
        web.switches["方格"].tap()
        XCTAssertTrue(pen.waitForExistence(timeout: 5))
    }

    private func checkRestoredDraft(in app: XCUIApplication) {
        let favorite = app.buttons["ink.draft.favorite1"]
        XCTAssertTrue(favorite.waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["ink.draft.marker"].exists)
        // The red question pen must not overwrite the draft preferences.
        let color = app.buttons["ink.draft.color"]
        color.tap()
        for setting in ["单线笔", "蓝色", "粗"] {
            XCTAssertTrue(app.buttons[setting].firstMatch.isSelected, setting)
        }
        app.buttons["绿色"].firstMatch.tap()
        favorite.tap()
        color.tap()
        XCTAssertTrue(app.buttons["蓝色"].firstMatch.isSelected)
        app.buttons["取消固定常用笔"].tap()
        color.tap()
        app.buttons["签字笔"].firstMatch.tap()
        app.buttons["ink.draft.more"].tap()
        app.buttons["自定义工具栏"].tap()
        app.buttons["恢复默认"].tap()
        app.buttons["ink.toolbar.done"].tap()
        XCTAssertTrue(app.buttons["ink.draft.marker"].waitForExistence(timeout: 5))
        let web = app.webViews.firstMatch
        snapshot("Restored grid paper")
        web.descendants(matching: .any)["草稿纸背景"].firstMatch.tap()
        checkSelected(web.switches["方格"])
        web.switches["点阵"].tap()
        XCTAssertTrue(color.waitForExistence(timeout: 5))
    }

    private func checkDraftPages(in app: XCUIApplication) {
        let web = app.webViews.firstMatch
        let previous = web.buttons["上一页"]
        web.buttons["添加草稿纸"].tap()
        XCTAssertTrue(previous.wait(for: \.isEnabled, toEqual: true, timeout: 8))
        web.descendants(matching: .any)["草稿纸缩略图"].firstMatch.tap()
        let first = web.descendants(matching: .any)["跳至第 1 页"].firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5))
        snapshot("Draft thumbnails")
        first.tap()
        XCTAssertTrue(previous.wait(for: \.isEnabled, toEqual: false, timeout: 8))
        // Returning via a thumbnail must restore an editable native drawing.
        clearAndUndo(in: app, layer: "draft")
    }

    private func clearAndUndo(in app: XCUIApplication, layer: String) {
        let more = app.buttons["ink.\(layer).more"]
        XCTAssertTrue(more.waitForExistence(timeout: 8))
        more.tap()
        app.buttons["清空笔迹"].firstMatch.tap()
        app.buttons["确认清空"].firstMatch.tap()
        let undo = app.buttons["ink.\(layer).undo"]
        XCTAssertTrue(undo.wait(for: \.isEnabled, toEqual: true, timeout: 6))
        undo.tap()
    }

    func testStudyScene() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        let app = XCUIApplication()
        app.launchArguments = ["-server", "http://127.0.0.1:31987/", "-AppleLanguages", "(zh-Hans)"]
        app.launch()
        let web = app.webViews.firstMatch
        // Start with an empty database or continue the previous test's sample.
        let entry = web.buttons.matching(NSPredicate(format: "label IN %@", ["试做一道例题", "继续练习"])).firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 60))
        entry.tap()
        let touch = app.buttons["ink.draft.finger"]
        XCTAssertTrue(touch.waitForExistence(timeout: 12))
        customizeDraft(in: app)
        markQuestion(in: app, color: "红色")
        let surface = app.descendants(matching: .any)["ink.question.surface"].firstMatch
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        let splitWidth = surface.frame.width

        // The floating panels must be reachable through the native canvas,
        // including after a cold launch without navigating to the lesson.
        web.buttons["展开面板"].tap()
        let questionWindow = web.buttons["收起题目浮窗"]
        XCTAssertTrue(questionWindow.waitForExistence(timeout: 6))
        web.descendants(matching: .any)["AI 助教"].firstMatch.tap()
        let chatWindow = web.buttons["收起AI 助教浮窗"]
        XCTAssertTrue(chatWindow.waitForExistence(timeout: 6))
        snapshot("Floating study")
        app.terminate()
        app.launch()
        XCTAssertTrue(chatWindow.waitForExistence(timeout: 30))
        XCTAssertTrue(questionWindow.exists)
        chatWindow.tap()
        XCTAssertTrue(chatWindow.waitForNonExistence(timeout: 5))
        questionWindow.tap()
        XCTAssertTrue(questionWindow.waitForNonExistence(timeout: 5))
        checkRestoredDraft(in: app)

        // Switch directly between the two full-screen layouts. The full
        // question must be interactive, unlike the draft's reference panel.
        let controls = web.descendants(matching: .any)
        controls["题目全屏"].firstMatch.tap()
        XCTAssertTrue(surface.waitForExistence(timeout: 10))
        XCTAssertGreaterThan(surface.frame.width, splitWidth)
        checkReadingSize(in: web, surface: surface)
        checkOption("A", in: web, tap: true)
        controls["草稿纸"].firstMatch.tap()
        let draftWindow = web.buttons["收起草稿纸浮窗"]
        XCTAssertTrue(draftWindow.waitForExistence(timeout: 6))
        XCTAssertTrue(touch.waitForExistence(timeout: 8))
        let paper = app.descendants(matching: .any)["ink.draft.surface"].firstMatch
        let original = paper.frame.size
        let handle = web.buttons["调整草稿纸浮窗大小"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        handle.press(forDuration: 0.15, thenDragTo: handle.withOffset(CGVector(dx: -72, dy: -56)),
                     withVelocity: .slow, thenHoldForDuration: 0.25)
        let resized = paper.frame.size
        XCTAssertLessThan(resized.width, original.width)
        XCTAssertLessThan(resized.height, original.height)
        if !touch.isSelected { touch.tap() }
        let start = paper.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5))
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 65, dy: 35)))
        XCTAssertTrue(app.buttons["ink.draft.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        snapshot("Question with writable draft")

        app.terminate()
        app.launch()
        XCTAssertTrue(draftWindow.waitForExistence(timeout: 30))
        XCTAssertTrue(touch.waitForExistence(timeout: 8))
        XCTAssertEqual(paper.frame.width, resized.width, accuracy: 1)
        XCTAssertEqual(paper.frame.height, resized.height, accuracy: 1)
        controls["草稿纸全屏"].firstMatch.tap()
        XCTAssertTrue(draftWindow.waitForNonExistence(timeout: 5))
        XCTAssertTrue(web.buttons["回放草稿纸"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        checkDraftPages(in: app)
        controls["左右分栏"].firstMatch.tap()
        XCTAssertTrue(web.buttons["展开面板"].waitForExistence(timeout: 8))
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        XCTAssertEqual(surface.frame.width, splitWidth, accuracy: 1)
        checkOption("A", in: web, tap: false)

        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(surface.waitForExistence(timeout: 10))
        let submit = web.buttons["提交答案"].firstMatch
        XCTAssertGreaterThan(paper.frame.minY, submit.frame.maxY)
        let direction = controls["分栏方向"].firstMatch
        direction.tap()
        controls["左右分栏"].firstMatch.tap()
        XCTAssertTrue(paper.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(paper.frame.minX, submit.frame.maxX)
        direction.tap()
        controls["自动"].firstMatch.tap()
        XCTAssertTrue(paper.waitForExistence(timeout: 8))
        // In portrait the compact layout switch must still be reachable.
        web.buttons["题目全屏"].firstMatch.tap()
        let returnToSplit = controls["上下分栏"].firstMatch
        XCTAssertTrue(returnToSplit.waitForExistence(timeout: 8))
        XCTAssertTrue(returnToSplit.isHittable)
        returnToSplit.tap()
        XCTAssertTrue(web.buttons["展开面板"].waitForExistence(timeout: 8))
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        XCTAssertGreaterThan(paper.frame.minY, submit.frame.maxY)
        web.descendants(matching: .any)["圈画"].firstMatch.tap()
        clearAndUndo(in: app, layer: "question")
        snapshot("Editable after rotation")
        web.descendants(matching: .any)["完成圈画"].firstMatch.tap()
        XCTAssertTrue(surface.waitForExistence(timeout: 8))
        checkOption("B", in: web, tap: true)
        web.buttons["今天"].firstMatch.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 10))
    }
}
