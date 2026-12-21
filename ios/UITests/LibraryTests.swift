import XCTest

/// Run on an empty simulator. The fixture changes drafts only.
final class LibraryTests: XCTestCase {
    @MainActor
    func testReviewBeforeSwitchingDraft() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Use a fresh iPhone or iPad simulator for this draft test.")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        defer { app.terminate() }
        let library = app.buttons["Library"].firstMatch
        XCTAssertTrue(library.waitForExistence(timeout: 20))
        library.tap()
        let save = app.buttons["Save a copy"]
        XCTAssertTrue(save.waitForExistence(timeout: 10))
        try XCTSkipUnless(app.staticTexts["Keep separate setups"].exists && app.staticTexts["All categories"].exists,
                          "This check needs an unused simulator with the original draft and an empty Library.")
        save.tap()
        let name = app.textFields["Work, study or home"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Study hours")
        app.buttons["Save"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Study hours"].waitForExistence(timeout: 5))
        app.buttons["Policy"].firstMatch.tap()
        app.buttons["All categories"].firstMatch.tap()
        app.buttons["Focus"].firstMatch.tap()
        library.tap()
        let compare = app.buttons["Compare with draft"].firstMatch
        XCTAssertTrue(compare.waitForExistence(timeout: 5))
        capture("Library")
        compare.tap()
        let changes = app.buttons.matching(NSPredicate(format: "label CONTAINS 'changed sites'")).firstMatch
        XCTAssertTrue(changes.waitForExistence(timeout: 10))
        capture("Review")
        changes.tap()
        XCTAssertTrue(app.navigationBars["Site changes"].waitForExistence(timeout: 5))
        capture("Changes")
        app.navigationBars.buttons.firstMatch.tap()
        let replace = app.buttons["Replace draft"]
        if !replace.isHittable { app.swipeUp() }
        replace.tap()
        XCTAssertTrue(app.buttons["All categories"].firstMatch.waitForExistence(timeout: 5))
        app.buttons["Undo edit"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Focus"].firstMatch.waitForExistence(timeout: 5))
        #endif
    }

    @MainActor
    private func capture(_ name: String) {
        let file = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        file.name = name
        file.lifetime = .keepAlways
        add(file)
    }
}
