import XCTest
final class Tests: XCTestCase {
    var app = XCUIApplication(bundleIdentifier: "qa.plan")
    func open(_ s: String) { app.launchEnvironment = ["SCENE": s]; app.launch(); sleep(5) }
    func shot(_ n: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "SHOT_" + n; a.lifetime = .keepAlways; add(a)
    }
    var stage: XCUIElement { app.otherElements["Maquette 3D du logement"].firstMatch }
    func testScan() {
        open("scan"); shot("carte")
        app.buttons["Voir en 3D"].tap(); sleep(5); shot("scan")
        XCTAssertTrue(stage.exists)
        var seen: [String] = []
        for (x, y) in [(0.5, 0.5), (0.35, 0.55), (0.6, 0.42), (0.7, 0.55), (0.3, 0.4), (0.5, 0.62), (0.45, 0.35)] {
            stage.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap(); usleep(700_000)
            seen.append(app.staticTexts.allElementsBoundByIndex.map(\.label).filter { $0.contains("cm") || $0.contains("m²") || $0.contains("de haut") }.joined(separator: "|"))
        }
        print("COTES", seen); shot("scan-touche")
        app.buttons["Relevé LiDAR"].tap(); sleep(4); shot("scan-lidar")
        app.buttons["Meubles"].tap(); app.buttons["Relevé LiDAR"].tap(); sleep(1)
        stage.swipeLeft(); sleep(3); shot("scan-tourne")
        stage.swipeLeft(); sleep(3); shot("scan-tourne2")
        app.buttons["Recentrer"].tap(); app.buttons["Murs entiers"].tap(); sleep(2); shot("scan-murs")
        app.buttons["2D"].tap(); sleep(1); shot("scan-2d")
        app.buttons["Fermer"].tap(); sleep(1)
        app.buttons["Projeter en réalité augmentée"].tap()
        XCTAssertEqual(app.staticTexts["log"].label, "ar")
    }
    func testLoft() {
        open("loft"); app.buttons["Voir en 3D"].tap(); sleep(5); shot("loft"); sleep(15); shot("loft-attente")
        stage.pinch(withScale: 2.2, velocity: 2); sleep(2); shot("loft-zoom")
        app.buttons["Recentrer"].tap(); sleep(1); stage.swipeDown(); sleep(2); shot("loft-dessus")
        stage.swipeUp(); stage.swipeUp(); sleep(2); shot("loft-rasant")
    }
    func testObjet() {
        open("objet"); sleep(10); shot("objet"); app.buttons["Forme"].tap(); sleep(1); shot("objet-forme")
    }
    func testNiche() {
        app = XCUIApplication(bundleIdentifier: "qa.niche")
        for s in ["murs", "partiel", "trouvee", "sol", "p1", "p2", "p3"] {
            app.launchEnvironment = ["SCENE": s]; app.launch(); sleep(7)
            if app.state != .runningForeground {
                print("LOG \(s) RealityKit arrêté, secours SceneKit")
                app.launchEnvironment = ["SCENE": s, "SECOURS": "1"]; app.launch(); sleep(5)
            }
            let l = app.staticTexts["log"].label
            print("LOG \(s) \(l)")
            XCTAssertFalse(l.contains("KO"), l)
            shot("niche-" + s)
        }
    }
    func testCadre() {
        app = XCUIApplication(bundleIdentifier: "qa.cadre")
        for s in 0...4 { open("\(s)"); shot("cadre-\(s)") }
    }
}
