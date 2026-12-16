// 저장소 규칙(AGENTS.md) 중 기본 린트 규칙으로 잡을 수 없는 것만 모은 Oxlint JS 플러그인.

const MEMO_HOOKS = new Set(["useMemo", "useCallback"]);

function hookName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier") return callee.property.name;
  return null;
}

// 훅 호출을 담은 문장(변수 선언, return 등)까지 올라간다. 근거 주석은 그 문장 바로 위에 둔다.
function enclosingStatement(node) {
  let current = node;
  while (current.parent && !/Statement$|Declaration$/.test(current.type)) current = current.parent;
  return current;
}

const memoNeedsReason = {
  meta: {
    type: "suggestion",
    docs: { description: "useMemo·useCallback은 계산 비용이나 참조 안정성 근거를 주석으로 남길 때만 쓴다." },
    messages: { missing: "{{hook}}는 기본값으로 쓰지 않습니다. 필요한 이유를 바로 위 주석으로 남기거나 훅을 제거하세요." },
  },
  create(context) {
    const source = context.sourceCode;
    return {
      CallExpression(node) {
        const hook = hookName(node.callee);
        if (!MEMO_HOOKS.has(hook)) return;
        const statement = enclosingStatement(node);
        const startLine = statement.loc.start.line;
        const hookLine = node.loc.start.line;
        // 문장 바로 위 두 줄 안, 또는 훅과 같은 줄·바로 윗줄의 주석을 근거로 본다.
        const reasoned = source.getAllComments().some(comment =>
          (comment.loc.end.line < startLine && comment.loc.end.line >= startLine - 2) ||
          (comment.loc.end.line >= hookLine - 1 && comment.loc.start.line <= hookLine));
        if (!reasoned) context.report({ node: node.callee, messageId: "missing", data: { hook } });
      },
    };
  },
};

export default {
  meta: { name: "3d-mapx" },
  rules: { "memo-needs-reason": memoNeedsReason },
};
