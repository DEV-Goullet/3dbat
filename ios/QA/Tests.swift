import XCTest
final class Tests: XCTestCase {
    let app = XCUIApplication()
    func testAll() {
        for s in ["murs", "partiel", "trouvee", "sol", "p1", "p2", "p3"] {
            app.launchEnvironment = ["SCENE": s]; app.launch(); sleep(5)
            let l = app.staticTexts["log"].label
            print("LOG \(s) \(l)")
            XCTAssertFalse(l.contains("KO"), l)
            let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "SHOT_" + s; a.lifetime = .keepAlways; add(a)
        }
    }
}
