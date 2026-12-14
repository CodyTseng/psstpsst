import ExpoModulesCore
import UIKit

public final class ExpoHeaderMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoHeaderMenu")
    Constant("supportsGlassTrigger") {
      if #available(iOS 26.0, *) { return true }
      return false
    }
    Constant("supportsGlassGroup") {
      if #available(iOS 26.0, *) { return true }
      return false
    }
    View(HeaderMenuView.self) {
      Events("onSelect")
      Prop("label") { (view, label: String) in view.button.accessibilityLabel = label }
      Prop("colorScheme") { (view, scheme: String) in
        view.button.overrideUserInterfaceStyle = scheme == "dark" ? .dark : .light
      }
      Prop("glassSymbol") { (view, symbol: String?) in view.glassSymbol = symbol }
      Prop("glassGroup") { (view, group: HeaderMenuGlassGroup?) in view.glassGroup = group }
      OnViewDidUpdateProps { view in view.updateGlass() }
      Prop("items") { (view, items: [HeaderMenuItem]) in view.setItems(items) }
    }
  }
}

private struct HeaderMenuGlassGroup: Record {
  @Field var leadingWidth: Double = 0
  @Field var rtl = false
}

private struct HeaderMenuItem: Record {
  @Field var key: String = ""
  @Field var title: String = ""
  @Field var systemImage: String?
  @Field var disabled = false
  @Field var destructive = false
  @Field var separatorBefore = false
}

private final class HeaderMenuView: ExpoView {
  let button = HeaderMenuButton(type: .custom)
  let onSelect = EventDispatcher()
  var glassSymbol: String?
  var glassGroup: HeaderMenuGlassGroup?
  private let leadingArtwork = UIView()
  private var drawnSymbol: String?
  private var drawnLeadingWidth: CGFloat = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    button.frame = bounds
    button.showsMenuAsPrimaryAction = true
    button.preferredMenuElementOrder = .fixed
    addSubview(button)
    leadingArtwork.frame = bounds
    leadingArtwork.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    leadingArtwork.isUserInteractionEnabled = false
    leadingArtwork.accessibilityElementsHidden = true
    button.addSubview(leadingArtwork)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    // Include the existing React Native glyph in UIKit's full-width menu preview.
    leadingArtwork.insertSubview(childComponentView, at: index)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  func updateGlass() {
    let leadingWidth = CGFloat(glassGroup?.leadingWidth ?? 0)
    let direction: UISemanticContentAttribute =
      glassGroup.map { $0.rtl ? .forceRightToLeft : .forceLeftToRight } ?? .unspecified
    button.semanticContentAttribute = direction
    guard glassSymbol != drawnSymbol || leadingWidth != drawnLeadingWidth else { return }
    drawnSymbol = glassSymbol
    drawnLeadingWidth = leadingWidth
    button.setGlassSymbol(glassSymbol, leadingWidth: leadingWidth)
  }

  func setItems(_ items: [HeaderMenuItem]) {
    var sections: [[UIMenuElement]] = [[]]
    for item in items {
      if item.separatorBefore && !sections[sections.count - 1].isEmpty {
        sections.append([])
      }
      var attributes: UIMenuElement.Attributes = []
      if item.disabled { attributes.insert(.disabled) }
      if item.destructive { attributes.insert(.destructive) }
      sections[sections.count - 1].append(
        UIAction(
          title: item.title,
          image: item.systemImage.flatMap { UIImage(systemName: $0) },
          attributes: attributes
        ) { [weak self] _ in
          self?.button.runAfterDismissal { [weak self] in self?.onSelect(["key": item.key]) }
        })
    }
    let children =
      sections.count == 1
      ? sections[0]
      : sections.map {
        UIMenu(options: .displayInline, children: $0)
      }
    button.menu = UIMenu(children: children)
  }
}
