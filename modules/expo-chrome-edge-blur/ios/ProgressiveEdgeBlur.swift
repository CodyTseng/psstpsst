import UIKit

/// Keep the shape and colour of scrolling content visible behind floating controls.
final class ProgressiveEdgeBlur: UIView {
  private let material = UIVisualEffectView()
  private let fade = GradientMask()
  private var animator: UIViewPropertyAnimator?

  var edge: UIRectEdge = .top {
    didSet { if oldValue != edge { setNeedsLayout() } }
  }

  var usesDarkMaterial = false {
    didSet { if oldValue != usesDarkMaterial { updateMaterial() } }
  }

  init() {
    super.init(frame: .zero)
    isUserInteractionEnabled = false
    addSubview(material)
    NotificationCenter.default.addObserver(
      self, selector: #selector(sceneWillEnterForeground(_:)),
      name: UIScene.willEnterForegroundNotification, object: nil
    )
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateMaterial()
  }

  @objc private func sceneWillEnterForeground(_ notification: Notification) {
    guard let scene = notification.object as? UIScene, scene === window?.windowScene else { return }
    // UIKit can discard the paused blur animation while the view stays attached.
    updateMaterial()
  }

  private func updateMaterial() {
    animator?.stopAnimation(true)
    animator = nil
    material.effect = nil
    guard window != nil else { return }

    // A navigation transition can override the paused blur animation if
    // it is created inside the transaction that attaches the screen.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.window != nil, self.animator == nil else { return }
      self.installMaterial()
    }
  }

  private func installMaterial() {
    // Limit the blur radius before masking. Full UIKit materials flatten
    // small avatars into the background even with a translucent page tint.
    let effect = UIBlurEffect(style: usesDarkMaterial ? .dark : .light)
    let animator = UIViewPropertyAnimator(duration: 1, curve: .linear) { [weak material] in
      material?.effect = effect
    }
    animator.fractionComplete = 0.20
    self.animator = animator
    material.contentView.backgroundColor =
      usesDarkMaterial
      ? UIColor.black.withAlphaComponent(0.08)
      : .clear
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    material.frame = bounds
    fade.frame = material.bounds
    fade.configure(bottom: edge == .bottom)
    // UIKit requires masks to be assigned directly to the visual effect view.
    material.mask = fade
  }

  private final class GradientMask: UIView {
    override class var layerClass: AnyClass { CAGradientLayer.self }

    func configure(bottom: Bool) {
      let gradient = layer as! CAGradientLayer
      // Fade from the content side so a taller safe area doesn't weaken the blur
      // behind the controls. The header also extends below the title row.
      let fadeLength: CGFloat = bottom ? 36 : 72
      let fraction = min(1, fadeLength / max(1, bounds.height))
      gradient.startPoint = CGPoint(x: 0.5, y: bottom ? fraction : 1 - fraction)
      gradient.endPoint = CGPoint(x: 0.5, y: bottom ? 0 : 1)
      guard gradient.colors == nil else { return }
      gradient.colors = [1, 0.99, 0.97, 0.94, 0.89, 0.82, 0.70, 0.52, 0.28, 0.08, 0].map {
        UIColor.black.withAlphaComponent($0).cgColor
      }
    }
  }
}
