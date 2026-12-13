import XCTest

@MainActor
final class HandwritingTests: XCTestCase {
    // Start the isolated localhost server in docs/ipad.md before running.
    // Use a new database per run so no real account or exercise is edited.
    func testPencilKitRoundTrip() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-server", "http://127.0.0.1:31987/", "-AppleLanguages", "(zh-Hans)"]
        app.launch()
        let web = app.webViews.firstMatch
        let sample = web.buttons["试做一道例题"]
        XCTAssertTrue(sample.waitForExistence(timeout: 40), "请先启动空白的本地测试库")
        sample.tap()
        let edit = web.buttons["用 Apple Pencil 打开草稿纸"]
        XCTAssertTrue(edit.waitForExistence(timeout: 10))
        edit.tap()
        let touch = app.navigationBars.buttons["允许手指书写"]
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        touch.tap()
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.65, dy: 0.35))
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 85, dy: 80)))
        let preview = XCTAttachment(screenshot: app.screenshot())
        preview.name = "PencilKit"
        preview.lifetime = .keepAlways
        add(preview)
        app.navigationBars.buttons["finishInk"].tap()
        let replay = web.buttons["回放草稿纸"]
        XCTAssertTrue(replay.waitForExistence(timeout: 10))
        XCTAssertTrue(replay.isEnabled)
        // Navigation flushes the outbox. A fresh process must be able to
        // reopen the synced page and erase its editable PencilKit stroke.
        web.buttons["学习概览"].firstMatch.tap()
        XCTAssertTrue(edit.waitForNonExistence(timeout: 10))
        app.terminate()
        app.launch()
        let practice = web.buttons["智能练习"]
        XCTAssertTrue(practice.waitForExistence(timeout: 30))
        practice.tap()
        XCTAssertTrue(edit.waitForExistence(timeout: 10))
        XCTAssertTrue(replay.isEnabled)
        edit.tap()
        XCTAssertTrue(touch.waitForExistence(timeout: 10))
        touch.tap()
        app.segmentedControls.buttons.element(boundBy: 3).tap()
        start.press(forDuration: 0.15, thenDragTo: start.withOffset(CGVector(dx: 85, dy: 80)))
        app.navigationBars.buttons["finishInk"].tap()
        let undo = web.buttons["撤销"].firstMatch
        XCTAssertTrue(undo.waitForExistence(timeout: 10))
        XCTAssertFalse(undo.isEnabled, "删除唯一的原生笔划后不应再有可撤销的笔迹")
    }
}
