import SwiftUI
import UIKit

/// Plan 2D en plein écran : pincer ou toucher deux fois pour zoomer, glisser pour se déplacer.
struct ZoomablePlan: View {
    let rooms: [RoomData]
    @State private var view = PlanZoom()

    var body: some View {
        VStack(spacing: 0) {
            Plan2DView(rooms: rooms, zoom: view.zoom, offset: view.offset)
                .overlay {
                    PlanZoomArea(view: view)
                        .accessibilityElement()
                        .accessibilityLabel("Plan du logement")
                }
            Divider()
            HStack(spacing: 10) {
                Text("Pincez pour zoomer, glissez pour vous déplacer")
                    .font(.caption).foregroundStyle(Theme.bark.opacity(0.7))
                    .lineLimit(2).minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                RoundIconButton(symbol: "arrow.counterclockwise", label: "Recentrer") { view.glide(to: 1) }
                    .disabled(!view.isZoomed)
                RoundIconButton(symbol: "minus", label: "Zoom arrière") { view.glide(to: view.zoom / ZoomGlide.step) }
                    .disabled(!view.isZoomed)
                RoundIconButton(symbol: "plus", label: "Zoom avant") { view.glide(to: view.zoom * ZoomGlide.step) }
                    .disabled(view.zoom >= PlanZoom.range.upperBound - 0.01)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
        }
        .background(.white)
    }
}

/// Bouton rond posé sur un plan ou une maquette.
struct RoundIconButton: View {
    let symbol: String
    let label: String
    let action: () -> Void
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.headline)
                .foregroundStyle(Theme.skyInk.opacity(isEnabled ? 1 : 0.3)).frame(width: 44, height: 44)
                .background(.white, in: Circle())
                .overlay(Circle().stroke(Theme.line, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// Zoom progressif des boutons et du double appui, image par image.
final class ZoomGlide {
    /// Grossissement d'un appui.
    static let step: CGFloat = 1.8
    private static let duration: CFTimeInterval = 0.25

    private var link: CADisplayLink?
    private var start: CFTimeInterval = 0
    private var done: CGFloat = 0
    private var factor: CGFloat = 1
    private var apply: (CGFloat) -> Void = { _ in }

    /// `apply` reçoit à chaque image la part du grossissement à ajouter ; leur produit vaut `factor`.
    func run(_ factor: CGFloat, apply: @escaping (CGFloat) -> Void) {
        // Appuis rapprochés : le reste du précédent s'ajoute au nouveau.
        self.factor = link == nil ? factor : factor * pow(self.factor, 1 - done)
        self.apply = apply
        done = 0
        start = CACurrentMediaTime()
        guard link == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    func stop() {
        link?.invalidate()
        link = nil
    }

    @objc private func tick() {
        let t = CGFloat(min((CACurrentMediaTime() - start) / Self.duration, 1))
        let eased = 1 - (1 - t) * (1 - t)
        let part = pow(factor, eased - done)
        done = eased
        if t >= 1 { stop() }
        apply(part)
    }
}

/// Grossissement et position du plan 2D.
@Observable
final class PlanZoom {
    static let range: ClosedRange<CGFloat> = 1...10

    fileprivate(set) var zoom: CGFloat = 1
    fileprivate(set) var offset: CGPoint = .zero
    @ObservationIgnored fileprivate weak var area: PlanZoomArea.ScrollView?

    var isZoomed: Bool { zoom > 1.01 }

    /// Zoom progressif autour du milieu de l'écran.
    func glide(to zoom: CGFloat) {
        guard let area else { return }
        area.glide(by: zoom / self.zoom, at: CGPoint(x: area.bounds.width / 2, y: area.bounds.height / 2))
    }
}

/// Gestes du plan 2D. Une zone de défilement vide apporte les gestes habituels de l'iPhone (élan, butées) ; le plan,
/// redessiné à chaque grossissement, reste net.
struct PlanZoomArea: UIViewRepresentable {
    let view: PlanZoom

    final class ScrollView: UIScrollView, UIScrollViewDelegate {
        var plan: PlanZoom?
        private let page = UIView()
        private let zoomGlide = ZoomGlide()
        private var pageSize = CGSize.zero

        func setUp() {
            delegate = self
            minimumZoomScale = PlanZoom.range.lowerBound
            maximumZoomScale = PlanZoom.range.upperBound
            bouncesZoom = false
            showsVerticalScrollIndicator = false
            showsHorizontalScrollIndicator = false
            contentInsetAdjustmentBehavior = .never
            backgroundColor = .clear
            addSubview(page)
            let double = UITapGestureRecognizer(target: self, action: #selector(doubleTapped))
            double.numberOfTapsRequired = 2
            addGestureRecognizer(double)
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard bounds.size != pageSize, bounds.width > 0, bounds.height > 0 else { return }
            // Cadre changé : le plan est réajusté en entier.
            zoomGlide.stop()
            pageSize = bounds.size
            zoomScale = 1
            page.frame = CGRect(origin: .zero, size: pageSize)
            contentSize = pageSize
            contentOffset = .zero
        }

        /// `point` : endroit de l'écran qui ne bouge pas.
        func glide(by factor: CGFloat, at point: CGPoint) {
            setContentOffset(contentOffset, animated: false) // arrête l'élan en cours
            zoomGlide.run(factor) { [weak self] step in self?.zoom(by: step, at: point) }
        }

        private func zoom(by factor: CGFloat, at point: CGPoint) {
            let old = zoomScale, new = min(max(old * factor, minimumZoomScale), maximumZoomScale)
            let fixed = CGPoint(x: (contentOffset.x + point.x) / old, y: (contentOffset.y + point.y) / old)
            zoomScale = new
            contentOffset = CGPoint(x: min(max(fixed.x * new - point.x, 0), max(pageSize.width * new - bounds.width, 0)),
                                    y: min(max(fixed.y * new - point.y, 0), max(pageSize.height * new - bounds.height, 0)))
        }

        @objc private func doubleTapped(_ g: UITapGestureRecognizer) {
            let p = g.location(in: self)
            glide(by: ZoomGlide.step, at: CGPoint(x: p.x - contentOffset.x, y: p.y - contentOffset.y))
        }

        private func publish() {
            guard let plan else { return }
            let offset = CGPoint(x: -contentOffset.x, y: -contentOffset.y)
            if plan.zoom != zoomScale { plan.zoom = zoomScale }
            if plan.offset != offset { plan.offset = offset }
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { page }
        func scrollViewDidScroll(_ scrollView: UIScrollView) { publish() }
        func scrollViewDidZoom(_ scrollView: UIScrollView) { publish() }
        func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) { zoomGlide.stop() }
        func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { zoomGlide.stop() }
    }

    func makeUIView(context: Context) -> ScrollView {
        let v = ScrollView()
        v.setUp()
        v.plan = view
        view.area = v
        return v
    }

    func updateUIView(_ v: ScrollView, context: Context) {}
}
