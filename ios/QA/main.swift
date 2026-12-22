import SwiftUI
import simd
func fmt(_ v: Float, _ unit: String, digits: Int = 2) -> String {
    String(format: "%.\(digits)f %@", v, unit).replacingOccurrences(of: ".", with: ",")
}
struct S { var n: SIMD3<Float>; var roll: Float; var phase: ReticleState.Phase; var d: Float?; var light: Bool; var msg: String }
func nrm(_ rx: Float, _ ry: Float) -> SIMD3<Float> { // rx vers le haut, ry vers la droite, degrés
    let a = rx * .pi/180, b = ry * .pi/180
    return simd_normalize([sin(b)*cos(a), sin(a), cos(b)*cos(a)])
}
let start = "Visez un point et touchez « Ajouter un point »"
let seg = "Segment : 124,3 cm   Total : 1,24 m"
let scenes: [S] = [
  S(n: [0,0,1], roll: 0, phase: .searching, d: nil, light: false, msg: start),
  S(n: nrm(50,0), roll: 0, phase: .surface, d: nil, light: false, msg: start),
  S(n: nrm(0,-45), roll: 20, phase: .surface, d: 0.8437, light: true, msg: "Premier point posé"),
  S(n: nrm(2,2), roll: 0, phase: .aligned, d: 2.418, light: true, msg: seg),
  S(n: nrm(76,0), roll: 0, phase: .grazing, d: 3.12, light: false, msg: seg),
  S(n: nrm(30,40), roll: 0, phase: .surface, d: 0.057, light: true, msg: seg),
]
struct Scene1: View {
  let s: S
  var state: ReticleState {
    var x = SIMD3<Float>(cos(s.roll * .pi/180), sin(s.roll * .pi/180), 0)
    x = simd_normalize(x - s.n * simd_dot(x, s.n))
    let on: Float = s.phase == .searching ? 0 : 1
    return ReticleState(phase: s.phase, normal: s.n, axis: x, closure: s.phase == .aligned ? 1 : 0, presence: on)
  }
  var body: some View {
    ZStack {
      Canvas { c, z in
        c.fill(Path(CGRect(origin: .zero, size: z)), with: .color(s.light ? Color(white: 0.93) : Color(red: 0.35, green: 0.27, blue: 0.2)))
        guard s.phase != .searching else { return }
        let u = state.axis, v = simd_cross(s.n, u)
        func pr(_ a: Float, _ b: Float) -> CGPoint? {
          let p = SIMD3<Float>(0,0,-2) + u*a + v*b
          guard p.z < -0.15 else { return nil }
          return CGPoint(x: z.width/2 + CGFloat(750*p.x / -p.z), y: z.height/2 - CGFloat(750*p.y / -p.z))
        }
        for k in -20...20 { for flip in [false, true] {
          var path = Path(); var pen = false
          for i in -80...80 {
            let a = Float(i)*0.05, b = Float(k)*0.2
            if let q = flip ? pr(b,a) : pr(a,b) { if pen { path.addLine(to: q) } else { path.move(to: q); pen = true } } else { pen = false }
          }
          c.stroke(path, with: .color(s.light ? .gray.opacity(0.6) : .white.opacity(0.3)), lineWidth: 1)
        } }
      }.ignoresSafeArea()
      ReticleHUD(state: state, liveDistance: s.d).frame(maxWidth: .infinity, maxHeight: .infinity).ignoresSafeArea().allowsHitTesting(false)
      VStack {
        HStack { Button {} label: { Image(systemName: "xmark").font(.headline.bold()).frame(width: 40, height: 40) }.buttonStyle(.candySky); Spacer() }.padding()
        Text(s.msg).font(.headline).foregroundStyle(Theme.skyInk).multilineTextAlignment(.center).padding(.horizontal, 14).padding(.vertical, 10).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12)).padding(.horizontal)
        Spacer()
        HStack(spacing: 16) {
          Button("Effacer") {}.buttonStyle(.candySky)
          Button("Ajouter un point") {}.buttonStyle(.candySun)
        }.controlSize(.large).padding(.bottom, 40)
      }
    }
  }
}
struct QAApp: App {
  var body: some Scene { WindowGroup { Scene1(s: scenes[Int(ProcessInfo.processInfo.environment["SCENE"] ?? "0")!]) } }
}
QAApp.main()
