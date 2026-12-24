import XCTest

final class Gestes: XCTestCase {
    let app = XCUIApplication()
    var pref: String { (try? String(contentsOfFile: "/tmp/qa-pref", encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }

    func ouvrir(_ scene: String) { app.launchEnvironment["SCENE"] = scene; app.launch(); sleep(3) }
    func photo(_ nom: String) {
        usleep(700_000)
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/qa-shots/\(pref)\(nom).png"))
    }
    func element(_ label: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch }

    func test1Plan() {
        ouvrir("2D")
        let plan = element("Plan du logement"), moins = app.buttons["Zoom arrière"], plus = app.buttons["Zoom avant"], recentrer = app.buttons["Recentrer"]
        XCTAssertTrue(plan.waitForExistence(timeout: 10))
        photo("2d-1-ajuste")
        XCTAssertFalse(moins.isEnabled)
        plan.pinch(withScale: 3, velocity: 3); photo("2d-2-pince")
        XCTAssertTrue(moins.isEnabled, "le pincement ne zoome pas")
        plan.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5)).press(forDuration: 0.05, thenDragTo: plan.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.4)))
        sleep(1); photo("2d-3-glisse")
        recentrer.tap(); sleep(1); photo("2d-4-recentre")
        XCTAssertFalse(moins.isEnabled, "le recentrage ne revient pas au plan entier")
        plan.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.45)).doubleTap(); sleep(1); photo("2d-5-double")
        XCTAssertTrue(moins.isEnabled, "le double appui ne zoome pas")
        for _ in 0..<6 where plus.isEnabled { plus.tap() }
        sleep(1); photo("2d-6-maximum")
        XCTAssertFalse(plus.isEnabled)
        for _ in 0..<8 where moins.isEnabled { moins.tap(); usleep(400_000) }
        XCTAssertFalse(moins.isEnabled)
    }

    func test2Volume() {
        ouvrir("3D")
        let vue = element("Maquette 3D du logement"), plus = app.buttons["Zoom avant"], moins = app.buttons["Zoom arrière"]
        XCTAssertTrue(vue.waitForExistence(timeout: 20))
        sleep(4); photo("3d-1-ajuste")
        vue.pinch(withScale: 2.5, velocity: 2); photo("3d-2-pince")
        app.buttons["Relevé LiDAR"].tap(); sleep(2); photo("3d-3-lidar-garde-le-zoom")
        app.buttons["Relevé LiDAR"].tap()
        app.buttons["Recentrer"].tap(); photo("3d-4-recentre")
        vue.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.6)).doubleTap(); sleep(1); photo("3d-5-double")
        plus.tap(); sleep(1); photo("3d-6-plus")
        for _ in 0..<3 { moins.tap() }
        sleep(1); photo("3d-7-moins")
    }

    func test3Fiche() {
        ouvrir("niches"); photo("niches")
        ouvrir("carte"); photo("carte-plan")
    }
}
