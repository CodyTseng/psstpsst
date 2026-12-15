import ExpoModulesCore
import UIKit

public final class ExpoDisplayDivisionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoDisplayDivision")
    View(DisplayDivisionView.self) {
      Events("onDivisionChange", "onCornerChange")
    }
  }
}

/// This noninteractive view covers the whole split container, including the
/// system rail. UIKit reports the fold in the view's own coordinate space.
private final class DisplayDivisionView: ExpoView {
  let onDivisionChange = EventDispatcher()
  let onCornerChange = EventDispatcher()
  private var previousCorner: CGRect?
  private var previous: CGRect?
  private var partiallyOpen = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    #if canImport(UIKit, _version: 9127.0.85)
      if #available(iOS 27.1, *) {
        addInteraction(
          UIHingeInteraction { [weak self] _, update in
            let partial = update.hinge?.status == .partiallyOpen
            guard let self, partial != self.partiallyOpen else { return }
            self.partiallyOpen = partial
            self.setNeedsLayout()
          })
      }
    #endif
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    #if canImport(UIKit, _version: 9127.0.85)
      if #available(iOS 27.1, *), window != nil, !bounds.isEmpty {
        // Only a single active top corner leaves a continuous toolbar row.
        let top = reservedRegions(kind: .occlusion).filter {
          $0.isActive && $0.frame.minY <= 0 && $0.frame.maxY > 0
        }
        let rect = top.count == 1 ? top[0].frame.intersection(bounds) : CGRect.zero
        let corner: CGRect? =
          rect.width > 0 && rect.width < bounds.width / 2
            && (rect.minX == 0 || rect.maxX == bounds.width) ? rect : nil
        if corner != previousCorner {
          previousCorner = corner
          onCornerChange([
            "left": corner?.minX == 0 ? corner?.width ?? 0 : 0,
            "right": corner?.maxX == bounds.width ? corner?.width ?? 0 : 0,
            "height": corner?.height ?? 0,
          ])
        }
        let region = reservedRegions(kind: .division, options: .includeInactive)
          .first { $0.frame.height > $0.frame.width && ($0.isActive || partiallyOpen) }
        let frame = region?.frame
        guard frame != previous else { return }
        previous = frame
        onDivisionChange(["center": frame?.midX ?? 0, "width": frame?.width ?? 0])
      }
    #endif
  }
}
