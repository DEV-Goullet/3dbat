# Copie des modèles sans RoomPlan ni ARKit, pour les essais hors appareil
s = open('App/Models.swift').read().replace('import RoomPlan\n', '')
i = s.index('extension SurfaceData {\n    init(_ s: CapturedRoom.Surface)'); j = s.index('// MARK: - Géométrie et métrés')
open('QA/gen/Modeles.swift', 'w').write(s[:i] + s[j:])
b = open('App/NicheScanBridge.swift').read().replace('import ARKit\n', 'import simd\n')
open('QA/gen/Pont.swift', 'w').write(b[:b.index('extension ARMeshAnchor')])
