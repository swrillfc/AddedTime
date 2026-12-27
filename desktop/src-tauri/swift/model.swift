// Apple's on-device model, for src/model.rs. Everything stays on this Mac.
import Foundation
#if canImport(FoundationModels) && arch(arm64)
import FoundationModels
#endif

private struct Request: Decodable {
    struct Field: Decodable {
        let name: String
        let description: String
        let choices: [String]?
    }
    let instructions: String
    let question: String
    let fields: [Field]
}

private struct Reply: Encodable {
    var values: [String: String]?
    var error: String?
}

private final class Box: @unchecked Sendable {
    private let lock = NSLock()
    private var reply = Reply(error: "It took too long.")
    func set(_ new: Reply) { lock.withLock { reply = new } }
    func get() -> Reply { lock.withLock { reply } }
}

/// The caller frees the result.
@_cdecl("added_time_model_state")
public func modelState() -> UnsafeMutablePointer<CChar>? {
    #if canImport(FoundationModels) && arch(arm64)
    guard #available(macOS 26.0, *) else { return strdup("old_system") }
    switch SystemLanguageModel.default.availability {
    case .available: return strdup("ready")
    case .unavailable(.appleIntelligenceNotEnabled): return strdup("off")
    case .unavailable(.modelNotReady): return strdup("preparing")
    default: return strdup("none")
    }
    #else
    return strdup("none")
    #endif
}

/// Fills in the fields of the request, as JSON. Waits for the model, so never call it on the main thread.
@_cdecl("added_time_ask_model")
public func askModel(_ json: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    let box = Box()
    let data = Data(String(cString: json).utf8)
    #if canImport(FoundationModels) && arch(arm64)
    if #available(macOS 26.0, *) {
        let done = DispatchSemaphore(value: 0)
        let task = Task.detached {
            do { box.set(Reply(values: try await fill(data))) } catch { box.set(Reply(error: error.localizedDescription)) }
            done.signal()
        }
        if done.wait(timeout: .now() + 60) == .timedOut { task.cancel() }
    } else {
        box.set(Reply(error: "This needs macOS 26 or later."))
    }
    #else
    box.set(Reply(error: "This Mac does not have Apple's model."))
    #endif
    guard let reply = try? JSONEncoder().encode(box.get()) else { return nil }
    return strdup(String(decoding: reply, as: UTF8.self))
}

#if canImport(FoundationModels) && arch(arm64)
@available(macOS 26.0, *)
private func fill(_ json: Data) async throws -> [String: String] {
    let request = try JSONDecoder().decode(Request.self, from: json)
    let properties = request.fields.map { field in
        let schema =
            if let choices = field.choices {
                DynamicGenerationSchema(name: field.name, description: nil, anyOf: choices)
            } else {
                DynamicGenerationSchema(type: String.self)
            }
        return DynamicGenerationSchema.Property(name: field.name, description: field.description, schema: schema)
    }
    let root = DynamicGenerationSchema(name: "SearchSettings", properties: properties)
    let schema = try GenerationSchema(root: root, dependencies: [])
    // A new session each time: an earlier question must not colour this one.
    let session = LanguageModelSession(instructions: request.instructions)
    let options = GenerationOptions(sampling: .greedy)
    let content = try await session.respond(to: request.question, schema: schema, options: options).content
    return try Dictionary(
        uniqueKeysWithValues: request.fields.map { ($0.name, try content.value(String.self, forProperty: $0.name)) })
}
#endif
