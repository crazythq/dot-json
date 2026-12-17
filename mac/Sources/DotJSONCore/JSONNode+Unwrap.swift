import Foundation

/// Result of attempting to unwrap (strip one object layer, keep children).
public enum JSONUnwrapResult: Equatable, Sendable {
    case success(JSONNode)
    case failure(JSONUnwrapFailure)
}

public enum JSONUnwrapFailure: Error, Equatable, LocalizedError, Sendable {
    case noChildren
    case rootAlreadyList
    case arrayItem
    case arrayNode
    case keyConflict(String)
    case missingPath

    public var errorDescription: String? {
        switch self {
        case .noChildren:
            return "No child nodes to unwrap."
        case .rootAlreadyList:
            return "Root is already a list."
        case .arrayItem:
            return "Array items cannot be unwrapped."
        case .arrayNode:
            return "Array nodes cannot be unwrapped."
        case .keyConflict(let key):
            return "Key conflict: \"" + key + "\"."
        case .missingPath:
            return "Node path not found."
        }
    }
}

extension JSONNode {
    /// Strip this object node and promote its children one level up.
    ///
    /// Rules follow DotJSON v1.1.8 §2.5. Always returns a result; callers show
    /// the failure message without disabling the menu item.
    public func unwrapping(at path: JSONPath) -> JSONUnwrapResult {
        if path.components.isEmpty {
            return unwrapRoot()
        }
        return unwrapNonRoot(at: path)
    }

    private func unwrapRoot() -> JSONUnwrapResult {
        switch self {
        case .object(let pairs):
            if pairs.isEmpty {
                return .failure(.noChildren)
            }
            if pairs.count == 1 {
                // Single child value becomes the new root; key is discarded.
                return .success(pairs[0].value)
            }
            // Multiple object children → list of single-key objects.
            let items = pairs.map { JSONNode.object([($0.key, $0.value)]) }
            return .success(.array(items))
        case .array(let items):
            if items.isEmpty {
                return .failure(.noChildren)
            }
            if items.count == 1 {
                return .success(items[0])
            }
            return .failure(.rootAlreadyList)
        default:
            return .failure(.noChildren)
        }
    }

    private func unwrapNonRoot(at path: JSONPath) -> JSONUnwrapResult {
        guard let last = path.components.last else {
            return unwrapRoot()
        }

        // Array items cannot be unwrapped (requirement).
        if case .index = last {
            return .failure(.arrayItem)
        }

        guard case .key(let targetKey) = last else {
            return .failure(.missingPath)
        }

        let parentPath = JSONPath(Array(path.components.dropLast()))
        guard let parent = optionalNode(at: parentPath) else {
            return .failure(.missingPath)
        }
        guard case .object(let parentPairs) = parent else {
            return .failure(.missingPath)
        }
        guard let targetIndex = parentPairs.firstIndex(where: { $0.key == targetKey }) else {
            return .failure(.missingPath)
        }
        let target = parentPairs[targetIndex].value

        switch target {
        case .array:
            return .failure(.arrayNode)
        case .object(let childPairs):
            if childPairs.isEmpty {
                return .failure(.noChildren)
            }
            // Conflict if any child key already exists on parent (excluding the target itself).
            let siblingKeys = Set(parentPairs.enumerated().compactMap { idx, pair -> String? in
                idx == targetIndex ? nil : pair.key
            })
            for (childKey, _) in childPairs {
                if siblingKeys.contains(childKey) {
                    return .failure(.keyConflict(childKey))
                }
            }
            // Splice children into parent at the target's position, preserving order.
            var newPairs: [(key: String, value: JSONNode)] = []
            newPairs.reserveCapacity(parentPairs.count - 1 + childPairs.count)
            for (idx, pair) in parentPairs.enumerated() {
                if idx == targetIndex {
                    newPairs.append(contentsOf: childPairs)
                } else {
                    newPairs.append(pair)
                }
            }
            let newParent = JSONNode.object(newPairs)
            do {
                let updated = try setting(newParent, at: parentPath)
                return .success(updated)
            } catch {
                return .failure(.missingPath)
            }
        default:
            return .failure(.noChildren)
        }
    }
}
