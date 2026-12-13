import XCTest

@MainActor
final class HandwritingTests: XCTestCase {
    func snapshot(_ title: String) {
        let preview = XCTAttachment(screenshot: XCUIApplication().screenshot())
        preview.name = title
        preview.lifetime = .keepAlways
        add(preview)
    }

    // Run against the isolated sample database in docs/ipad.md.
    func testPencilKitRoundTrip() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-server", "http://127.0.0.1:31987/", "-AppleLanguages", "(zh-Hans)"]
        app.launch()
        let web = app.webViews.firstMatch
        let sample = web.buttons["试做一道例题"]
        XCTAssertTrue(sample.waitForExistence(timeout: 75), "请先启动空白的本地测试库")
        sample.tap()
        let touch = app.buttons["ink.draft.finger"]
        XCTAssertTrue(touch.waitForExistence(timeout: 12))
        touch.tap()
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.66, dy: 0.43))
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 150, dy: 0)))
        let replay = web.buttons["回放草稿纸"]
        XCTAssertTrue(replay.wait(for: \.isEnabled, toEqual: true, timeout: 10))
        let second = start.withOffset(CGVector(dx: 0, dy: 75))
        second.press(forDuration: 0.15, thenDragTo: second.withOffset(CGVector(dx: 40, dy: 30)))
        snapshot("Inline")
        // Navigation must flush the native layer even without a Done button.
        web.buttons["学习概览"].firstMatch.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 10))
        app.terminate()
        app.launch()
        let practice = web.buttons["智能练习"]
        XCTAssertTrue(practice.waitForExistence(timeout: 60))
        practice.tap()
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        XCTAssertTrue(replay.isEnabled)
        touch.tap()
        app.buttons["ink.draft.eraser"].tap()
        let center = start.withOffset(CGVector(dx: 75, dy: -35))
        center.press(forDuration: 0.15, thenDragTo: center.withOffset(CGVector(dx: 0, dy: 70)))
        XCTAssertTrue(app.buttons["ink.draft.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 6))
        snapshot("Erased")
        replay.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 8))
        snapshot("Replay")
        web.buttons["结束回放"].tap()
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        web.descendants(matching: .any)["圈画"].firstMatch.tap()
        XCTAssertTrue(app.buttons["ink.question.finger"].waitForExistence(timeout: 8))
        app.buttons["ink.question.finger"].tap()
        let mark = app.coordinate(withNormalizedOffset: CGVector(dx: 0.18, dy: 0.34))
        mark.press(forDuration: 0.15, thenDragTo: mark.withOffset(CGVector(dx: 90, dy: 15)))
        XCTAssertTrue(app.buttons["ink.question.undo"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        snapshot("Question")
        web.descendants(matching: .any)["完成圈画"].firstMatch.tap()
        XCTAssertTrue(app.buttons["ink.question.finger"].waitForNonExistence(timeout: 8))
        web.buttons["添加草稿纸"].tap()
        XCTAssertTrue(web.buttons["上一页"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        web.buttons["上一页"].tap()
        XCTAssertTrue(web.buttons["下一页"].wait(for: \.isEnabled, toEqual: true, timeout: 8))
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        snapshot("Restored")
        web.buttons["学习概览"].firstMatch.tap()
        XCTAssertTrue(touch.waitForNonExistence(timeout: 10))
    }
}
