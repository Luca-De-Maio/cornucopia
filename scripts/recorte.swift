// Recorta el sujeto de una foto con Vision (macOS 14+) y guarda un PNG con transparencia.
// Uso: swift recorte.swift <entrada.jpg> <salida.png>
import AppKit
import CoreImage
import Vision

let args = CommandLine.arguments
guard args.count == 3, let src = CIImage(contentsOf: URL(fileURLWithPath: args[1])) else {
    FileHandle.standardError.write("uso: recorte <entrada> <salida.png>\n".data(using: .utf8)!); exit(2)
}
let req = VNGenerateForegroundInstanceMaskRequest()
let handler = VNImageRequestHandler(ciImage: src)
do {
    try handler.perform([req])
    guard let obs = req.results?.first else { print("sin sujeto"); exit(1) }
    let buf = try obs.generateMaskedImage(ofInstances: obs.allInstances, from: handler, croppedToInstancesExtent: true)
    let out = CIImage(cvPixelBuffer: buf)
    let ctx = CIContext()
    try ctx.writePNGRepresentation(of: out, to: URL(fileURLWithPath: args[2]), format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!)
    print("ok")
} catch { print("error: \(error)"); exit(1) }
