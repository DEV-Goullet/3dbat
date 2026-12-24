# Copie des modèles sans RoomPlan ni ARKit, et de la carte des niches, pour les essais hors appareil
s = open('App/Models.swift').read().replace('import RoomPlan\n', '')
i = s.index('extension SurfaceData {\n    init(_ s: CapturedRoom.Surface)'); j = s.index('// MARK: - Géométrie et métrés')
open('QA/gen/Modeles.swift', 'w').write(s[:i] + s[j:])
b = open('App/NicheScanBridge.swift').read().replace('import ARKit\n', 'import simd\n')
open('QA/gen/Pont.swift', 'w').write(b[:b.index('extension ARMeshAnchor')])
d = open('App/ProjectDetailView.swift').read()
card = d[d.index('                // Niches mesurées sur place'):d.index('                // Pièces\n')]
f = d[d.index('    private func revealDetail'):d.index('    private func roomCard')]
open('QA/gen/Carte.swift', 'w').write('''import SwiftUI
struct Magasin { func save(_ p: Bat3DProject) {} }
struct CarteNiches: View {
    @State var project: Bat3DProject
    @State var measuringNiche = false
    let store = Magasin()
    var body: some View { ScrollView { VStack(spacing: 18) {
''' + card + '} .padding(20) }.background(Theme.background) }\n' + f + '}\n')
