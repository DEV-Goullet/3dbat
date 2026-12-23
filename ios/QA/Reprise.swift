import XCTest
final class Reprise: XCTestCase {
    var app = XCUIApplication(bundleIdentifier: "qa.logement")
    func open(_ s: String) { app.launchEnvironment = ["SCENE": s]; app.launch(); sleep(4) }
    func shot(_ n: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = "SHOT_" + n; a.lifetime = .keepAlways; add(a)
    }
    func reach(_ e: XCUIElement) { for _ in 0..<14 where !(e.exists && e.isHittable) { app.swipeUp() } }
    func testCartes() {
        app = XCUIApplication(bundleIdentifier: "qa.cadre")
        for s in [0, 3, 5, 6, 7, 8, 9] { open("\(s)"); shot("scan-\(s)") }
    }
    func testParcoursScan() {
        app = XCUIApplication(bundleIdentifier: "qa.cadre")
        open("0")
        app.buttons["Pièce terminée"].tap(); app.buttons["Continuer le scan"].tap()
        XCTAssertTrue(app.buttons["Pièce terminée"].waitForExistence(timeout: 3))
        app.buttons["Pièce terminée"].tap(); app.buttons["Valider la pièce"].tap()
        XCTAssertTrue(app.buttons["Pièce suivante"].waitForExistence(timeout: 3))
        app.buttons["Fermer"].tap(); sleep(1); shot("scan-quitter")
        app.buttons["Enregistrer la pièce validée"].tap()
        XCTAssertTrue(app.staticTexts["Enregistré"].waitForExistence(timeout: 6))
    }
    func testNouveau() {
        open("vide"); shot("accueil-vide")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'logement'")).firstMatch.tap()
        app.buttons["Fin du scan"].tap(); sleep(3); shot("nouveau-projet")
        XCTAssertTrue(app.staticTexts["surface au sol"].exists)
    }
    func testReprise() {
        open("projet"); shot("accueil")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'logement'")).firstMatch.tap(); sleep(1); shot("choix")
        app.buttons["Compléter « Appartement rue Pasteur »"].tap()
        XCTAssertTrue(app.buttons["Fin du scan"].waitForExistence(timeout: 6))
        app.buttons["Fin du scan"].tap()
        XCTAssertTrue(app.buttons["Valider la position"].waitForExistence(timeout: 8)); sleep(1); shot("placer-1")
        app.buttons["Tourner de 90 degrés vers la droite"].tap(); sleep(1); shot("placer-tourne")
        app.buttons["Tourner de 90 degrés vers la gauche"].tap()
        let plan = app.descendants(matching: .any)["Plan : pièces à placer"].firstMatch
        plan.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)).press(forDuration: 0.1, thenDragTo: plan.coordinate(withNormalizedOffset: CGVector(dx: 0.62, dy: 0.62)))
        sleep(1); shot("placer-2")
        app.buttons["Valider la position"].tap(); sleep(3); shot("fiche")
        reach(app.buttons["Ajouter des pièces"]); shot("pieces")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Séjour'")).firstMatch.tap(); sleep(1); shot("piece-ouverte")
        app.buttons["Supprimer la pièce"].firstMatch.tap(); sleep(1); shot("supprimer")
    }
}
