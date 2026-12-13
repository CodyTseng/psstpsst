internal import SDWebImage
import UIKit

@main
struct AnimatedAVIFTest {
  static func main() throws {
    let data = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
    let manager = SDImageCodersManager.shared
    let coder = AnimatedAVIFCoder()
    precondition(!coder.canDecode(from: Data("....ftypavif".utf8)))
    precondition(!coder.canDecode(from: data.prefix(8)))
    manager.addCoder(coder)
    guard let image = SDAnimatedImage(data: data) else { fatalError("AVIF did not decode") }
    precondition(image.animatedImageFrameCount == 2)
    precondition(image.animatedImageLoopCount == 0)
    for index in 0..<UInt(2) {
      precondition(abs(image.animatedImageDuration(at: index) - 0.25) < 0.001)
      guard let frame = image.animatedImageFrame(at: index)?.cgImage else { fatalError("No frame") }
      let pixel = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
      pixel.draw(frame, in: CGRect(x: 0, y: 0, width: 1, height: 1))
      let rgba = pixel.data!.assumingMemoryBound(to: UInt8.self)
      precondition(index == 0 ? rgba[0] > rgba[2] : rgba[2] > rgba[0])
    }
    print("Decoded red and blue AVIF frames at 250 ms each")
  }
}
