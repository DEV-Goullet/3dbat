import XCTest
final class Tests: XCTestCase {
    let app = XCUIApplication()
    func open(_ scene: String, flip: Bool = false) {
        app.launchEnvironment = ["SCENE": scene, "FLIP": flip ? "1" : "0"]
        app.launch(); sleep(6)
    }
    func shot(_ n: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "SHOT_" + n; a.lifetime = .keepAlways; add(a)
    }
    func testStatic() {
        for s in ["processing", "failed", "viewer", "lists"] { open(s); shot(s) }
        for s in ["tour", "tour-fini"] { open(s); shot(s); open(s, flip: true); shot(s + "-flip") }
        open("reticle", flip: true); shot("reticle-flip")
        open("viewer", flip: true); shot("viewer-flip")
    }
    func testReview() {
        open("review"); shot("review")
        let m = app.otherElements["Modèle 3D"].firstMatch
        XCTAssertTrue(m.exists)
        m.swipeLeft(); sleep(2); shot("review-tourne")
        m.pinch(withScale: 2, velocity: 2); sleep(1); shot("review-zoom")
        app.buttons["Recentrer"].tap(); app.buttons["Forme"].tap(); sleep(1); shot("review-forme")
        app.textFields.firstMatch.tap(); sleep(2); shot("review-clavier")
    }
    func testFlipped() {
        open("review", flip: true); shot("flip-review")
        let m = app.otherElements["Modèle 3D"].firstMatch
        m.swipeLeft(); sleep(2); shot("flip-tourne")
        app.buttons["Recommencer"].firstMatch.tap(); sleep(1); shot("flip-question")
        app.buttons["Continuer avec celui-ci"].tap(); sleep(1)
        app.textFields.firstMatch.tap(); sleep(2); shot("flip-clavier")
        app.typeText(" X\n"); sleep(2)
        app.buttons["Garder"].tap(); sleep(1)
        XCTAssertTrue(app.staticTexts["log"].label.hasPrefix("garde"), app.staticTexts["log"].label)
        shot("flip-garde")
    }
}
