import Foundation
import ModelIO
import UIKit
import simd

/// Convertit le modèle USDZ d'Object Capture en GLB (une texture couleur, positions en mètres, sol à y = 0, centré),
/// format lu directement par la WebApp (three.js).
enum GLBWriter {
    struct Result { let data: Data; let size: SIMD3<Float> }

    enum Failure: LocalizedError {
        case empty
        var errorDescription: String? { "Le modèle calculé est vide." }
    }

    static func convert(usdz: URL, maxTexture: CGFloat = 1024) throws -> Result {
        let asset = MDLAsset(url: usdz)
        asset.loadTextures()
        let meshes = (asset.childObjects(of: MDLMesh.self) as? [MDLMesh]) ?? []

        var positions: [SIMD3<Float>] = []
        var normals: [SIMD3<Float>] = []
        var uvs: [SIMD2<Float>] = []
        var indices: [UInt32] = []
        var texture: CGImage?
        var hasNormals = true
        var hasUV = true

        for mesh in meshes {
            let world = MDLTransform.globalTransform(with: mesh, atTime: 0)
            let nmat = simd_float3x3(columns: (
                SIMD3(world.columns.0.x, world.columns.0.y, world.columns.0.z),
                SIMD3(world.columns.1.x, world.columns.1.y, world.columns.1.z),
                SIMD3(world.columns.2.x, world.columns.2.y, world.columns.2.z)
            )).inverse.transpose
            let count = mesh.vertexCount
            let base = UInt32(positions.count)
            guard let pos = mesh.vertexAttributeData(forAttributeNamed: MDLVertexAttributePosition, as: .float3) else { continue }
            let nrm = mesh.vertexAttributeData(forAttributeNamed: MDLVertexAttributeNormal, as: .float3)
            let tex = mesh.vertexAttributeData(forAttributeNamed: MDLVertexAttributeTextureCoordinate, as: .float2)
            if nrm == nil { hasNormals = false }
            if tex == nil { hasUV = false }
            for i in 0..<count {
                let p = pos.dataStart.advanced(by: i * pos.stride).assumingMemoryBound(to: Float.self)
                let w = world * SIMD4<Float>(p[0], p[1], p[2], 1)
                positions.append(SIMD3(w.x, w.y, w.z))
                if let nrm {
                    let n = nrm.dataStart.advanced(by: i * nrm.stride).assumingMemoryBound(to: Float.self)
                    let v = nmat * SIMD3(n[0], n[1], n[2])
                    let l = simd_length(v)
                    normals.append(l > 0 ? v / l : SIMD3(0, 1, 0))
                } else { normals.append(SIMD3(0, 1, 0)) }
                if let tex {
                    let t = tex.dataStart.advanced(by: i * tex.stride).assumingMemoryBound(to: Float.self)
                    uvs.append(SIMD2(t[0], 1 - t[1]))
                } else { uvs.append(SIMD2(0, 0)) }
            }
            for case let sub as MDLSubmesh in mesh.submeshes ?? [] {
                guard sub.geometryType == .triangles else { continue }
                let ib = sub.indexBuffer(asIndexType: .uInt32)
                let map = ib.map()
                let ptr = map.bytes.assumingMemoryBound(to: UInt32.self)
                for k in 0..<sub.indexCount { indices.append(base + ptr[k]) }
                if texture == nil, let prop = sub.material?.property(with: .baseColor),
                   let t = prop.textureSamplerValue?.texture,
                   let img = t.imageFromTexture()?.takeUnretainedValue() {
                    texture = img
                }
            }
        }
        guard !positions.isEmpty, !indices.isEmpty else { throw Failure.empty }

        // centrage : milieu en x et z, dessous à y = 0
        var lo = positions[0], hi = positions[0]
        for p in positions { lo = simd_min(lo, p); hi = simd_max(hi, p) }
        let shift = SIMD3<Float>((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2)
        for i in positions.indices { positions[i] -= shift }
        let size = hi - lo

        var jpeg: Data?
        if let texture, hasUV {
            let ui = UIImage(cgImage: texture)
            let s = min(1, maxTexture / max(ui.size.width, ui.size.height))
            let target = CGSize(width: (ui.size.width * s).rounded(), height: (ui.size.height * s).rounded())
            let fmt = UIGraphicsImageRendererFormat()
            fmt.scale = 1
            let small = UIGraphicsImageRenderer(size: target, format: fmt).image { _ in ui.draw(in: CGRect(origin: .zero, size: target)) }
            jpeg = small.jpegData(compressionQuality: 0.82)
        }

        return Result(data: pack(positions: positions, normals: hasNormals ? normals : nil, uvs: jpeg != nil ? uvs : nil, indices: indices, jpeg: jpeg, size: size), size: size)
    }

    // MARK: Écriture du conteneur GLB

    private static func pack(positions: [SIMD3<Float>], normals: [SIMD3<Float>]?, uvs: [SIMD2<Float>]?, indices: [UInt32], jpeg: Data?, size: SIMD3<Float>) -> Data {
        var bin = Data()
        var views: [[String: Any]] = []
        var accessors: [[String: Any]] = []
        func align() { while bin.count % 4 != 0 { bin.append(0) } }
        func addView(_ d: Data, target: Int?) -> Int {
            align()
            var v: [String: Any] = ["buffer": 0, "byteOffset": bin.count, "byteLength": d.count]
            if let target { v["target"] = target }
            bin.append(d)
            views.append(v)
            return views.count - 1
        }
        func floats(_ a: [Float]) -> Data { a.withUnsafeBufferPointer { Data(buffer: $0) } }

        let flatPos = positions.flatMap { [$0.x, $0.y, $0.z] }
        var lo = positions[0], hi = positions[0]
        for p in positions { lo = simd_min(lo, p); hi = simd_max(hi, p) }
        accessors.append(["bufferView": addView(floats(flatPos), target: 34962), "componentType": 5126, "count": positions.count, "type": "VEC3",
                          "min": [lo.x, lo.y, lo.z], "max": [hi.x, hi.y, hi.z]])
        var attrs: [String: Int] = ["POSITION": 0]
        if let normals {
            accessors.append(["bufferView": addView(floats(normals.flatMap { [$0.x, $0.y, $0.z] }), target: 34962), "componentType": 5126, "count": normals.count, "type": "VEC3"])
            attrs["NORMAL"] = accessors.count - 1
        }
        if let uvs {
            accessors.append(["bufferView": addView(floats(uvs.flatMap { [$0.x, $0.y] }), target: 34962), "componentType": 5126, "count": uvs.count, "type": "VEC2"])
            attrs["TEXCOORD_0"] = accessors.count - 1
        }
        let idx = indices.withUnsafeBufferPointer { Data(buffer: $0) }
        accessors.append(["bufferView": addView(idx, target: 34963), "componentType": 5125, "count": indices.count, "type": "SCALAR"])
        let idxAcc = accessors.count - 1

        var material: [String: Any] = ["pbrMetallicRoughness": ["metallicFactor": 0, "roughnessFactor": 0.9] as [String: Any], "doubleSided": true]
        var json: [String: Any] = [
            "asset": ["version": "2.0", "generator": "3DBat Object Capture"],
            "scene": 0,
            "scenes": [["nodes": [0]]],
            "nodes": [["mesh": 0, "name": "objet"]],
            "meshes": [["primitives": [["attributes": attrs, "indices": idxAcc, "material": 0]]]],
            "extras": ["size": [size.x, size.y, size.z]],
        ]
        if let jpeg {
            let iv = addView(jpeg, target: nil)
            json["images"] = [["bufferView": iv, "mimeType": "image/jpeg"]]
            json["textures"] = [["source": 0]]
            json["samplers"] = [["magFilter": 9729, "minFilter": 9987]]
            material["pbrMetallicRoughness"] = ["metallicFactor": 0, "roughnessFactor": 0.9, "baseColorTexture": ["index": 0]] as [String: Any]
        }
        json["materials"] = [material]
        align()
        json["bufferViews"] = views
        json["accessors"] = accessors
        json["buffers"] = [["byteLength": bin.count]]

        var jdata = (try? JSONSerialization.data(withJSONObject: json)) ?? Data()
        while jdata.count % 4 != 0 { jdata.append(0x20) }
        var out = Data()
        func u32(_ v: Int) { var x = UInt32(v).littleEndian; out.append(Data(bytes: &x, count: 4)) }
        u32(0x46546C67) // glTF
        u32(2)
        u32(12 + 8 + jdata.count + 8 + bin.count)
        u32(jdata.count); u32(0x4E4F534A) // JSON
        out.append(jdata)
        u32(bin.count); u32(0x004E4942) // BIN
        out.append(bin)
        return out
    }
}
