import SwiftUI
import UIKit

@available(iOS 26.0, *)
struct GlassSegments: UIViewRepresentable {
  let options: [Segment]
  let selection: String
  let compact: Bool
  let height: CGFloat
  var maximumWidth: CGFloat? = nil
  let onSelect: (String) -> Void

  struct Segment: Equatable {
    let id: String
    let label: String
  }

  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.layoutDirection) private var direction

  func makeUIView(context: Context) -> Control {
    let control = Control()
    updateUIView(control, context: context)
    return control
  }

  func updateUIView(_ control: Control, context: Context) {
    control.semanticContentAttribute =
      direction == .rightToLeft ? .forceRightToLeft : .forceLeftToRight
    control.overrideUserInterfaceStyle = colorScheme == .dark ? .dark : .light
    control.compact = compact
    control.onSelect = onSelect
    control.update(options: options, selection: selection)
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView control: Control, context: Context)
    -> CGSize?
  {
    let naturalWidth = control.fittingWidth
    let proposedWidth = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? naturalWidth
    let width =
      compact ? min(naturalWidth, proposedWidth, maximumWidth ?? naturalWidth) : proposedWidth
    return CGSize(width: width, height: height)
  }

  final class Control: UIView {
    private static let labelPadding: CGFloat = 16
    private static let fittingPadding: CGFloat = 8
    private let picker = UISegmentedControl()
    private var options: [Segment] = []
    private var labelWidths: [CGFloat] = []
    var compact = false {
      didSet { if compact != oldValue { setNeedsLayout() } }
    }
    var onSelect: ((String) -> Void)?

    init() {
      super.init(frame: .zero)
      // UIKit draws its own lifted glass lens over the track and text.
      picker.addTarget(self, action: #selector(selectionChanged), for: .valueChanged)
      addSubview(picker)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    var fittingWidth: CGFloat {
      let width =
        compact ? labelWidths.reduce(0, +) : (labelWidths.max() ?? 0) * CGFloat(labelWidths.count)
      return width + Self.fittingPadding
    }

    override func layoutSubviews() {
      super.layoutSubviews()
      picker.frame = bounds
      for (index, width) in segmentWidths.enumerated()
      where picker.widthForSegment(at: index) != width {
        picker.setWidth(width, forSegmentAt: index)
      }
    }

    private var segmentWidths: [CGFloat] {
      guard !labelWidths.isEmpty, bounds.width > 0 else { return [] }
      let width = bounds.width
      let count = CGFloat(labelWidths.count)
      let equal = width / count
      guard compact else { return labelWidths.map { _ in equal } }

      let ideal = labelWidths.reduce(0, +)
      // Leave equal usable space in a narrow slot. Share the rest by label width.
      let base = min(equal, labelWidths.min() ?? 0, 36)
      let remaining = width - base * count
      let flexible = ideal - base * count
      guard flexible > 0 else { return labelWidths.map { _ in equal } }
      return labelWidths.map { base + remaining * ($0 - base) / flexible }
    }

    func update(options: [Segment], selection: String) {
      if self.options != options {
        self.options = options
        let font = UIFont.preferredFont(forTextStyle: .subheadline, compatibleWith: traitCollection)
        labelWidths = options.map {
          ceil(($0.label as NSString).size(withAttributes: [.font: font]).width) + 2
            * Self.labelPadding
        }
        picker.removeAllSegments()
        for (index, option) in options.enumerated() {
          picker.insertSegment(withTitle: option.label, at: index, animated: false)
        }
        setNeedsLayout()
      }

      let index = options.firstIndex { $0.id == selection } ?? UISegmentedControl.noSegment
      if picker.selectedSegmentIndex != index {
        picker.selectedSegmentIndex = index
      }
    }

    @objc
    private func selectionChanged() {
      guard options.indices.contains(picker.selectedSegmentIndex) else { return }
      onSelect?(options[picker.selectedSegmentIndex].id)
    }
  }
}
