import UIKit

final class HeaderMenuButton: UIButton {
  private var dismissalShield: UIControl?
  private var pendingSelection: (() -> Void)?
  private var leadingWidth: CGFloat = 0

  override var accessibilityFrame: CGRect {
    get {
      guard leadingWidth > 0 else { return super.accessibilityFrame }
      let inset = min(leadingWidth, bounds.width)
      let isRTL = effectiveUserInterfaceLayoutDirection == .rightToLeft
      let frame = CGRect(
        x: isRTL ? 0 : inset, y: 0, width: bounds.width - inset, height: bounds.height)
      return UIAccessibility.convertToScreenCoordinates(frame, in: self)
    }
    set { super.accessibilityFrame = newValue }
  }

  func setGlassSymbol(_ symbol: String?, leadingWidth: CGFloat = 0) {
    guard #available(iOS 26.0, *) else { return }
    self.leadingWidth = leadingWidth
    guard let symbol else {
      configuration = nil
      return
    }

    // UIKit must own the visible button to use it as the menu's animation source.
    var glass = UIButton.Configuration.glass()
    glass.cornerStyle = .capsule
    glass.contentInsets = NSDirectionalEdgeInsets(
      top: 0, leading: leadingWidth, bottom: 0, trailing: 0)
    glass.indicator = .none
    glass.baseForegroundColor = .label
    let weight: UIImage.SymbolWeight = symbol == "plus" ? .regular : .medium
    glass.image = UIImage(
      systemName: symbol,
      withConfiguration: UIImage.SymbolConfiguration(pointSize: 20, weight: weight))
    configuration = glass
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willDisplayMenuFor configuration: UIContextMenuConfiguration,
    animator: UIContextMenuInteractionAnimating?
  ) {
    super.contextMenuInteraction(interaction, willDisplayMenuFor: configuration, animator: animator)
    guard dismissalShield == nil, let root = window?.rootViewController?.viewIfLoaded else {
      return
    }

    // Own touches in the app surface while UIKit presents its menu above it.
    let shield = UIControl(frame: root.bounds)
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    shield.accessibilityElementsHidden = true
    shield.addAction(
      UIAction { [weak self] _ in
        self?.contextMenuInteraction?.dismissMenu()
      }, for: .touchUpInside)
    root.addSubview(shield)
    dismissalShield = shield
  }

  override func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    willEndFor configuration: UIContextMenuConfiguration,
    animator: UIContextMenuInteractionAnimating?
  ) {
    super.contextMenuInteraction(interaction, willEndFor: configuration, animator: animator)
    guard let shield = dismissalShield else { return }
    if let animator {
      animator.addCompletion { [weak self] in self?.finishDismissal(of: shield) }
    } else {
      finishDismissal(of: shield)
    }
  }

  func runAfterDismissal(_ action: @escaping () -> Void) {
    // Commands can open another modal. Run them once the system menu is gone.
    if dismissalShield == nil {
      action()
    } else {
      pendingSelection = action
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      dismissalShield?.removeFromSuperview()
      dismissalShield = nil
      pendingSelection = nil
    }
  }

  private func finishDismissal(of shield: UIControl) {
    guard dismissalShield === shield else { return }
    shield.removeFromSuperview()
    dismissalShield = nil
    let action = pendingSelection
    pendingSelection = nil
    action?()
  }
}
