import UIKit

/// Each material fades inward at a different distance from the window edge.
final class ProgressiveEdgeBlur: UIView {
  private let passes: [(bottomExtent: CGFloat, topEndInset: CGFloat, effect: UIVisualEffectView, mask: GradientMask)] = [
    (1, 0, UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterial)), GradientMask()),
    (0.78, 4, UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterial)), GradientMask()),
    (0.52, 10, UIVisualEffectView(effect: UIBlurEffect(style: .systemMaterial)), GradientMask())
  ]

  var edge: UIRectEdge = .top {
    didSet { if oldValue != edge { setNeedsLayout() } }
  }

  var usesDarkMaterial = false {
    didSet {
      guard oldValue != usesDarkMaterial else { return }
      passes[0].effect.effect = UIBlurEffect(style: usesDarkMaterial ? .dark : .systemUltraThinMaterial)
      // The .dark material lifts near-black surfaces. Taper this correction with
      // the material's mask so the chrome doesn't leave a gray band on them.
      passes[0].effect.contentView.backgroundColor = usesDarkMaterial
        ? UIColor.black.withAlphaComponent(0.45)
        : .clear
      for pass in passes.dropFirst() { pass.effect.isHidden = usesDarkMaterial }
      setNeedsLayout()
    }
  }

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    for pass in passes { addSubview(pass.effect) }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func layoutSubviews() {
    super.layoutSubviews()
    let bottom = edge == .bottom
    for (bottomExtent, topEndInset, effect, mask) in passes {
      guard !effect.isHidden else { continue }
      let height = bottom ? bounds.height * bottomExtent : max(0, bounds.height - topEndInset)
      effect.frame = CGRect(x: 0, y: bottom ? bounds.height - height : 0, width: bounds.width, height: height)
      mask.frame = effect.bounds
      mask.configure(bottom: bottom)
      // UIKit requires masks to be assigned directly to the visual effect view.
      effect.mask = mask
    }
  }

  private final class GradientMask: UIView {
    override class var layerClass: AnyClass { CAGradientLayer.self }
    private var gradient: CAGradientLayer { layer as! CAGradientLayer }
    private var configuredBottom: Bool?

    init() {
      super.init(frame: .zero)
    }

    func configure(bottom: Bool) {
      // Preserve full blur through the title. With the default title-row
      // height, the weakest pass only starts fading at its center.
      let height = bounds.height
      let start = bottom ? 1 : (height > 36 ? 1 - 36 / height : 0)
      gradient.startPoint = CGPoint(x: 0.5, y: start)
      guard configuredBottom != bottom else { return }
      configuredBottom = bottom
      gradient.endPoint = CGPoint(x: 0.5, y: bottom ? 0 : 1)
      if bottom {
        gradient.colors = [UIColor.black.cgColor, UIColor.black.cgColor, UIColor.clear.cgColor]
        gradient.locations = [0, 0.24, 1]
      } else {
        // Taper smoothly as each pass reaches its lower edge.
        gradient.colors = [1, 0.96, 0.84, 0.68, 0.50, 0.32, 0.16, 0.04, 0].map {
          UIColor.black.withAlphaComponent($0).cgColor
        }
        gradient.locations = [0, 0.12, 0.25, 0.38, 0.50, 0.62, 0.75, 0.88, 1]
      }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }
  }
}
