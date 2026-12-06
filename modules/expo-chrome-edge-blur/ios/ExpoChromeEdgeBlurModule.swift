import ExpoModulesCore
import UIKit

public final class ExpoChromeEdgeBlurModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoChromeEdgeBlur")
    View(ChromeEdgeBlurView.self) {
      Prop("edge") { (view, edge: String) in view.edge = edge == "bottom" ? .bottom : .top }
      Prop("colorScheme") { (view, scheme: String) in
        view.overrideUserInterfaceStyle = scheme == "dark" ? .dark : .light
        view.usesDarkMaterial = scheme == "dark"
      }
    }
  }
}

private final class ChromeEdgeBlurView: ExpoView {
  private let blur = ProgressiveEdgeBlur()

  var usesDarkMaterial: Bool {
    get { blur.usesDarkMaterial }
    set { blur.usesDarkMaterial = newValue }
  }

  var edge: UIRectEdge {
    get { blur.edge }
    set { blur.edge = newValue }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    blur.frame = bounds
    blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(blur)
  }
}
