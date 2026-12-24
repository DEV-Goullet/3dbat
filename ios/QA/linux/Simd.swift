import Foundation
typealias F3 = SIMD3<Float>
func simd_dot(_ a: F3, _ b: F3) -> Float { (a * b).sum() }
func simd_length(_ a: F3) -> Float { simd_dot(a, a).squareRoot() }
func simd_distance(_ a: F3, _ b: F3) -> Float { simd_length(a - b) }
func simd_normalize(_ a: F3) -> F3 { a / simd_length(a) }
func simd_min(_ a: F3, _ b: F3) -> F3 { pointwiseMin(a, b) }
func simd_max(_ a: F3, _ b: F3) -> F3 { pointwiseMax(a, b) }
struct simd_float4x4 { var columns: (SIMD4<Float>, SIMD4<Float>, SIMD4<Float>, SIMD4<Float>)
    init(_ a: SIMD4<Float>, _ b: SIMD4<Float>, _ c: SIMD4<Float>, _ d: SIMD4<Float>) { columns = (a, b, c, d) } }
let matrix_identity_float4x4 = simd_float4x4(SIMD4(1, 0, 0, 0), SIMD4(0, 1, 0, 0), SIMD4(0, 0, 1, 0), SIMD4(0, 0, 0, 1))
