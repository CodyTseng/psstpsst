import ExpoModulesCore
import UIKit

public final class ExpoSheetPresentationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoSheetPresentation")
    View(SheetPresentationView.self) {
      Events("onInsetsChange")
      Prop("contentHeight") { (view, height: Double) in
        view.contentHeight = CGFloat(height)
      }
      Prop("grabber") { (view, visible: Bool) in
        view.grabber = visible
      }
      Prop("dark") { (view, dark: Bool) in
        view.dark = dark
      }
      OnViewDidUpdateProps { view in view.configure() }
    }
  }
}

// React Native owns presentation and dismissal. Configure only the enclosing
// page sheet, leaving its delegate and the scroll view's pan recognizer intact.
private final class SheetPresentationView: ExpoView {
  var contentHeight: CGFloat = 0
  var grabber = true
  var dark = false
  let onInsetsChange = EventDispatcher()
  private weak var current: UISheetPresentationController?
  private var resolvedHeight: CGFloat = -1
  private struct Insets: Equatable {
    let keyboard: CGFloat
    let bottom: CGFloat
    let clearRail: Bool
  }
  private var lastInsets: Insets?
  private let keyboardProbe = KeyboardProbe()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    keyboardProbe.translatesAutoresizingMaskIntoConstraints = false
    addSubview(keyboardProbe)
    NSLayoutConstraint.activate([
      keyboardProbe.topAnchor.constraint(equalTo: topAnchor),
      keyboardProbe.bottomAnchor.constraint(equalTo: keyboardLayoutGuide.topAnchor),
      keyboardProbe.leadingAnchor.constraint(equalTo: leadingAnchor),
      keyboardProbe.widthAnchor.constraint(equalToConstant: 1),
    ])
    keyboardProbe.onLayout = { [weak self] in self?.reportInsets() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    configure()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    configure()
    reportInsets()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    setNeedsLayout()
  }

  private func reportInsets() {
    guard let window, !bounds.isEmpty else { return }
    let covered = bounds.height - keyboardLayoutGuide.layoutFrame.minY
    let overlap = covered > safeAreaInsets.bottom + 1 ? ceil(covered) : 0
    // A short sheet can inherit the window's entire vertical bar inset even
    // when the clock and camera are completely above the presented surface.
    var clearRail = false
    #if canImport(UIKit, _version: 9127.0.85)
      if #available(iOS 27.1, *), window.traitCollection.verticalBarEdge != .unspecified {
        clearRail = !reservedRegions(kind: .occlusion).contains {
          $0.isActive && $0.frame.intersects(bounds)
        }
      }
    #endif
    let insets = Insets(
      keyboard: overlap, bottom: overlap > 0 ? 0 : safeAreaInsets.bottom,
      clearRail: clearRail)
    guard insets != lastInsets else { return }
    lastInsets = insets
    onInsetsChange([
      "keyboard": insets.keyboard, "bottom": insets.bottom, "clearRail": insets.clearRail,
    ])
  }

  func configure() {
    guard window != nil else { return }
    var responder = next
    while let node = responder, !(node is UIViewController) { responder = node.next }
    guard let controller = responder as? UIViewController,
      controller.modalPresentationStyle == .pageSheet,
      let sheet = controller.sheetPresentationController
    else { return }
    let appearance: UIUserInterfaceStyle = dark ? .dark : .light
    if controller.overrideUserInterfaceStyle != appearance {
      controller.overrideUserInterfaceStyle = appearance
    }
    if sheet.prefersGrabberVisible != grabber { sheet.prefersGrabberVisible = grabber }
    if current !== sheet {
      current = sheet
      resolvedHeight = contentHeight
      sheet.prefersEdgeAttachedInCompactHeight = true
      sheet.prefersScrollingExpandsWhenScrolledToEdge = false
      sheet.detents = [
        .custom(identifier: .init("content")) { [weak self] context in
          let height = self?.resolvedHeight ?? 0
          return height > 0 ? min(height, context.maximumDetentValue) : context.maximumDetentValue
        }
      ]
    } else if resolvedHeight != contentHeight {
      resolvedHeight = contentHeight
      sheet.animateChanges { sheet.invalidateDetents() }
    }
  }
}

private final class KeyboardProbe: UIView {
  var onLayout: (() -> Void)?
  override func layoutSubviews() {
    super.layoutSubviews()
    onLayout?()
  }
}
