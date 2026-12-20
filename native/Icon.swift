import AppKit

let folder = URL(fileURLWithPath:CommandLine.arguments[1],isDirectory:true)
try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
for size in [16,32,128,256,512] {
    for scale in [1,2] {
        let pixels = size * scale
        let image = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:pixels,pixelsHigh:pixels,bitsPerSample:8,
            samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
        let context = NSGraphicsContext.current!.cgContext
        context.scaleBy(x:CGFloat(pixels) / 1024,y:CGFloat(pixels) / 1024)
        NSColor(calibratedWhite:0.10,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:100,y:100,width:824,height:824),xRadius:190,yRadius:190).fill()
        NSColor(calibratedWhite:0.95,alpha:1).setStroke()
        let line = NSBezierPath()
        line.lineWidth = 48
        line.lineCapStyle = .round
        line.move(to:NSPoint(x:380,y:535))
        line.curve(to:NSPoint(x:648,y:489),controlPoint1:NSPoint(x:485,y:535),controlPoint2:NSPoint(x:542,y:489))
        line.stroke()
        NSColor(calibratedWhite:0.95,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:252,y:454,width:166,height:162),xRadius:39,yRadius:39).fill()
        NSBezierPath(roundedRect:NSRect(x:605,y:408,width:166,height:162),xRadius:39,yRadius:39).fill()
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        try image.representation(using:.png,properties:[:])!.write(to:folder.appendingPathComponent("icon_\(size)x\(size)\(suffix).png"))
    }
}
