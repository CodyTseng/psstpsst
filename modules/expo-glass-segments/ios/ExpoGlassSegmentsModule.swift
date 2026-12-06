import ExpoModulesCore
import ExpoUI
import SwiftUI

public final class ExpoGlassSegmentsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ExpoGlassSegments")
    Constant("usesNavigationSegments") { true }
    Constant("supportsIntrinsicWidthLimit") { true }
    ExpoUIView(GlassSegmentsView.self)
  }
}

private struct GlassSegmentOption: Record {
  @Field var value: String = ""
  @Field var label: String = ""
}

private final class GlassSegmentsProps: UIBaseViewProps {
  @Field var options: [GlassSegmentOption] = []
  @Field var selection = ""
  @Field var compact = false
  @Field var height: Double = 44
  @Field var maximumWidth: Double?
  var onSelectionChange = EventDispatcher()
}

private struct GlassSegmentsView: ExpoSwiftUI.View {
  @ObservedObject var props: GlassSegmentsProps

  var body: some View {
    if #available(iOS 26.0, *) {
      GlassSegments(
        options: props.options.map { .init(id: $0.value, label: $0.label) },
        selection: props.selection,
        compact: props.compact,
        height: props.height,
        maximumWidth: props.maximumWidth.map { CGFloat($0) },
        onSelect: { props.onSelectionChange(["selection": $0]) }
      )
    }
  }
}
