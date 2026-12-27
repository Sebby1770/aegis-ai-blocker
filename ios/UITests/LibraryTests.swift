import XCTest

/// Run on an empty simulator. The fixture changes drafts only.
final class LibraryTests: XCTestCase {
    @MainActor
    func testAegisSpacePreviewAndReview() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Use a fresh simulator for this draft test.")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        defer { app.terminate() }
        let open = app.buttons["open-spaces"].firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 20))
        try XCTSkipUnless(app.buttons["All categories"].firstMatch.exists && !app.buttons["Undo edit"].firstMatch.isEnabled,
                          "Use an empty draft in a fresh simulator.")
        if !open.isHittable { app.swipeUp() }
        capture("Home")
        open.tap()
        let active = app.staticTexts["space-active"].firstMatch
        XCTAssertTrue(active.waitForExistence(timeout: 10))
        XCTAssertEqual(active.label, "Focus")
        XCTAssertEqual(app.staticTexts["space-clock"].firstMatch.label, "10:00")
        capture("Space")
        let forecast = app.buttons.matching(NSPredicate(format: "label CONTAINS '76h allowed per week'")).firstMatch
        XCTAssertTrue(forecast.waitForExistence(timeout: 5))
        XCTAssertTrue(forecast.label.contains("Blocks Mon 20:00"))
        app.buttons["space-day-6"].firstMatch.tap()
        XCTAssertEqual(active.label, "Strict no-AI")
        XCTAssertTrue(forecast.label.contains("Opens Sat 13:00"))
        app.buttons["space-day-1"].firstMatch.tap()
        XCTAssertEqual(active.label, "Focus")
        let review = app.buttons["space-review"].firstMatch
        if !review.isHittable { app.swipeUp() }
        review.tap()
        XCTAssertTrue(app.navigationBars["Review policy"].waitForExistence(timeout: 5))
        capture("SpaceReview")
        app.buttons["Cancel"].firstMatch.tap()
        XCTAssertTrue(review.waitForExistence(timeout: 5))
        review.tap()
        let replace = app.buttons["Replace draft"].firstMatch
        XCTAssertTrue(app.navigationBars["Review policy"].waitForExistence(timeout: 5))
        if !replace.isHittable { app.swipeUp() }
        XCTAssertTrue(replace.waitForExistence(timeout: 5))
        replace.tap()
        XCTAssertTrue(app.staticTexts["Draft saved. Safari rules are unchanged."].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Focus"].firstMatch.exists)
        app.buttons["Undo edit"].firstMatch.tap()
        XCTAssertTrue(app.buttons["All categories"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Undo edit"].firstMatch.isEnabled)
        #endif
    }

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
    func testPolicyLabReviewAndUndo() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Use a fresh simulator for this draft test.")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        defer { app.terminate() }
        let lab = app.buttons["open-policy-lab"].firstMatch
        XCTAssertTrue(lab.waitForExistence(timeout: 20))
        try XCTSkipUnless(app.buttons["All categories"].firstMatch.exists && !app.buttons["Undo edit"].firstMatch.isEnabled,
                          "Use a fresh simulator with an empty draft.")
        capture("Policy")
        lab.tap()
        let example = app.buttons["Try developer example"].firstMatch
        XCTAssertTrue(example.waitForExistence(timeout: 10))
        if !example.isHittable { app.swipeUp() }
        capture("LabInput")
        example.tap()
        let review = app.buttons["lab-review"].firstMatch
        XCTAssertTrue(review.waitForExistence(timeout: 10))
        app.buttons["compare-presets"].firstMatch.tap()
        let focus = app.buttons["preview-focus"].firstMatch
        XCTAssertTrue(focus.waitForExistence(timeout: 10))
        if !focus.isHittable { app.swipeUp() }
        capture("LabPolicies")
        focus.tap()
        let api = app.buttons["api.openai.com"].firstMatch
        XCTAssertTrue(api.waitForExistence(timeout: 5))
        api.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'inherit a block from openai.com'")).firstMatch.waitForExistence(timeout: 5))
        capture("LabResults")
        review.tap()
        let fixes = app.switches["Include suggested fixes"].firstMatch
        XCTAssertTrue(fixes.waitForExistence(timeout: 10))
        let save = app.buttons["lab-save"].firstMatch
        XCTAssertEqual(save.label, "Save selected policy")
        let changed = app.buttons.matching(NSPredicate(format: "label CONTAINS 'changed sites'")).firstMatch
        XCTAssertTrue(changed.waitForExistence(timeout: 5))
        // On iPad the bottom action can cover the first optional row.
        if fixes.frame.maxY >= save.frame.minY || !fixes.isHittable { changed.swipeUp() }
        XCTAssertLessThan(fixes.frame.maxY, save.frame.minY)
        // SwiftUI exposes the whole row as a switch, including the inactive label on iPad.
        fixes.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
            .withOffset(CGVector(dx: -26, dy: 0)).tap()
        capture("LabFixes")
        XCTAssertEqual(save.label, "Save policy and fixes")
        save.tap()
        XCTAssertTrue(app.staticTexts["Draft saved. Safari rules are unchanged."].waitForExistence(timeout: 5))
        let undo = app.buttons["Undo edit"].firstMatch
        XCTAssertTrue(undo.isEnabled)
        XCTAssertTrue(app.buttons["Focus"].firstMatch.exists)
        undo.tap()
        XCTAssertTrue(app.buttons["All categories"].firstMatch.exists)
        XCTAssertFalse(undo.isEnabled)
        XCTAssertTrue(app.buttons["Redo edit"].firstMatch.isEnabled)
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
