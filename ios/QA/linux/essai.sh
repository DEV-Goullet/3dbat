set -e
cd "$(dirname "$0")/../.."
mkdir -p QA/gen /tmp/l && python3 QA/modeles.py
swiftc -frontend -parse App/*.swift QA/ecrans/*.swift
# la mesure en 3 points est dans un fichier SwiftUI : on n'en garde que le calcul
python3 - <<'P'
s = open('App/NicheMeasureCards.swift').read(); i = s.index('/// Niche mesurée'); j = s.index('private func cm(', i)
open('/tmp/l/Mesure.swift', 'w').write('import Foundation\nimport simd\n' + s[i:j])
P
cp QA/gen/*.swift QA/Essais.swift QA/linux/*.swift App/NicheDetector.swift App/WallReveal.swift /tmp/l
sed -i '/^import simd/d' /tmp/l/*.swift
swiftc -O /tmp/l/*.swift -o /tmp/l/essai && /tmp/l/essai
