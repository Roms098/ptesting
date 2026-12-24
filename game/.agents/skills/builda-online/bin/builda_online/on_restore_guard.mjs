import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, relative, resolve } from "node:path";

const SDK_MODULE = "@cysj/room";
const ON_RESTORE_ERROR_CODE = "ROOM_ON_RESTORE_UNINITIALIZED_STATE";
const ON_RESTORE_WARNING_CODE = "ROOM_ON_RESTORE_ADVISORY";

const KNOWN_NON_INIT_ROOM_METHODS = new Set([
  "log",
  "broadcast",
  "broadcastJson",
  "broadcastOn",
  "broadcastJsonOn",
  "patchState",
  "lockRoom",
  "releaseRoom",
  "disconnect",
  "random",
  "randomInt",
  "randomUint64",
  "unixTimeMillis",
  "runAsync",
  "onMessage",
  "cloudEnqueue",
  "cloudReadCurrent",
  "cloudReadManyCurrent",
  "cloudFlush",
  "cloudLoadSnapshot",
  "doOrder",
  "doOrderV2",
  "fulfill",
  "readConfig",
  "requestRoomSwitch",
  "pollRoomSwitch",
  "discardGameDataGeneration",
  "configureGameLifecycle",
  "configureManagedQueue",
]);

const DEFERRED_CALLBACK_METHODS = new Set([
  "runAsync",
  "onMessage",
  "cloudFlush",
  "cloudLoadSnapshot",
  "doOrder",
  "doOrderV2",
]);

const SYNC_ARRAY_CALLBACK_METHODS = new Set([
  "forEach",
  "map",
  "filter",
  "some",
  "every",
  "reduce",
  "reduceRight",
  "find",
  "findIndex",
  "flatMap",
]);

const OBJECT_THROWS_ON_UNDEFINED_METHODS = new Set([
  "keys",
  "values",
  "entries",
  "getOwnPropertyNames",
  "getOwnPropertySymbols",
  "getOwnPropertyDescriptors",
  "getPrototypeOf",
  "hasOwn",
]);

const MAX_HELPER_DEPTH = 4;
const MAX_INHERITANCE_DEPTH = 16;

function realPath(target) {
  return existsSync(target) ? realpathSync(target) : target;
}

function isInside(target, root) {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function analyzeOnRestoreFiles(ts, { files, displayRoot, sdkRoot }) {
  const normalizedDisplayRoot = realPath(displayRoot);
  const normalizedSdkRoot = sdkRoot ? realPath(sdkRoot) : undefined;
  const normalizedFiles = [...new Set(files.map((item) => realPath(resolve(item))))];

  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true,
    checkJs: false,
    allowImportingTsExtensions: true,
    noEmit: true,
    noLib: true,
    types: [],
    skipLibCheck: true,
  };
  if (normalizedSdkRoot) {
    const sdkIndex = resolve(normalizedSdkRoot, "index.ts");
    const sdkDts = resolve(normalizedSdkRoot, "index.d.ts");
    if (existsSync(sdkIndex)) {
      compilerOptions.paths = { [SDK_MODULE]: [sdkIndex] };
    } else if (existsSync(sdkDts)) {
      compilerOptions.paths = { [SDK_MODULE]: [sdkDts] };
    }
  }

  const program = ts.createProgram({
    rootNames: normalizedFiles,
    options: compilerOptions,
  });
  const checker = program.getTypeChecker();

  const inSdk = (declaration) => {
    if (!normalizedSdkRoot) return false;
    const file = realPath(resolve(declaration.getSourceFile().fileName));
    return isInside(file, normalizedSdkRoot);
  };

  const inUserFiles = new Set(normalizedFiles);
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const sfPath = realPath(resolve(sf.fileName));
    if (normalizedSdkRoot && isInside(sfPath, normalizedSdkRoot)) continue;
    if (sfPath.split(/[\\/]/).includes("node_modules")) continue;
    if (isInside(sfPath, normalizedDisplayRoot)) {
      inUserFiles.add(sfPath);
    }
  }
  const allUserClasses = [];
  for (const file of inUserFiles) {
    const sourceFile = program.getSourceFile(file);
    if (!sourceFile) continue;
    collectClasses(ts, sourceFile, allUserClasses);
  }

  const fileImportsSdkRoom = (sourceFile, identName, namespaceName) => {
    for (const stmt of sourceFile.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteralLike(stmt.moduleSpecifier)) continue;
      if (stmt.moduleSpecifier.text !== SDK_MODULE) continue;
      const clause = stmt.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const bindings = clause.namedBindings;
      if (!bindings) continue;
      if (namespaceName && ts.isNamespaceImport(bindings) && bindings.name.text === namespaceName) {
        return true;
      }
      if (identName && ts.isNamedImports(bindings)) {
        for (const spec of bindings.elements) {
          if (spec.isTypeOnly) continue;
          const imported = (spec.propertyName ?? spec.name).text;
          if (imported === "Room" && spec.name.text === identName) return true;
        }
      }
    }
    return false;
  };

  const resolveDirectBase = (cls) => {
    const heritage = cls.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword);
    const expr = heritage?.types[0]?.expression;
    if (!expr) return { kind: "none" };
    const unwrapped = unwrapExpression(ts, expr);

    let symbol = checker.getSymbolAtLocation(
      ts.isPropertyAccessExpression(unwrapped) ? unwrapped.name : unwrapped,
    );
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias)) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    if (symbol) {
      const decls = symbol.declarations ?? [];
      if (symbol.name === "Room" && decls.some(inSdk)) {
        return { kind: "sdk-room" };
      }
      for (const decl of decls) {
        if (ts.isClassLike(decl)) {
          const declFile = realPath(resolve(decl.getSourceFile().fileName));
          if (inUserFiles.has(declFile)) {
            return { kind: "user-class", node: decl };
          }
        }
      }
    }

    const sourceFile = cls.getSourceFile();
    if (ts.isIdentifier(unwrapped) && fileImportsSdkRoom(sourceFile, unwrapped.text, undefined)) {
      return { kind: "sdk-room" };
    }
    if (
      ts.isPropertyAccessExpression(unwrapped)
      && unwrapped.name.text === "Room"
      && ts.isIdentifier(unwrapped.expression)
      && fileImportsSdkRoom(sourceFile, undefined, unwrapped.expression.text)
    ) {
      return { kind: "sdk-room" };
    }
    return { kind: "other" };
  };

  const getRoomInheritanceChain = (cls) => {
    const chain = [];
    const seen = new Set();
    let current = cls;
    for (let depth = 0; depth < MAX_INHERITANCE_DEPTH; depth += 1) {
      if (seen.has(current)) return null;
      seen.add(current);
      chain.push(current);
      const base = resolveDirectBase(current);
      if (base.kind === "sdk-room") return chain;
      if (base.kind === "user-class") {
        current = base.node;
        continue;
      }
      return null;
    }
    return null;
  };

  const roomChains = new Map();
  const derivedByBase = new Map();
  for (const cls of allUserClasses) {
    const chain = getRoomInheritanceChain(cls);
    if (!chain) continue;
    roomChains.set(cls, chain);
    for (let i = 1; i < chain.length; i += 1) {
      const base = chain[i];
      if (!derivedByBase.has(base)) derivedByBase.set(base, []);
      derivedByBase.get(base).push(cls);
    }
  }

  const errors = [];
  const warnings = [];

  for (const [cls, chain] of roomChains.entries()) {
    const onRestoreMember = findOwnMember(ts, cls, "onRestore");
    if (!onRestoreMember) continue;
    const fnInfo = extractCallableMember(ts, onRestoreMember);
    if (!fnInfo || !fnInfo.body) continue;

    const methodMap = new Map();
    const superMethodMap = new Map();
    for (let idx = 0; idx < chain.length; idx += 1) {
      const item = chain[idx];
      for (const member of item.members) {
        const name = getStaticPropertyName(ts, member.name);
        if (!name) continue;
        const callable = extractCallableMember(ts, member);
        if (!callable || !callable.body) continue;
        if (!methodMap.has(name)) methodMap.set(name, { member, callable, ownerIndex: idx });
        if (idx > 0 && !superMethodMap.has(name)) superMethodMap.set(name, { member, callable, ownerIndex: idx });
      }
    }

    const usesStateElsewhere = classOrDerivedUsesState(ts, cls, chain, derivedByBase);
    const preInitializedState = chainPreInitializesState(ts, chain);
    const snapshotParamNames = extractSnapshotParamNames(ts, fnInfo.parameters);
    const result = analyzeOnRestoreFunction(ts, {
      fnInfo,
      memberNode: onRestoreMember,
      methodMap,
      superMethodMap,
      chain,
      displayRoot: normalizedDisplayRoot,
      snapshotParamNames,
      usesStateElsewhere,
      preInitializedState,
    });
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  }

  return { errors, warnings };
}

function collectClasses(ts, node, output) {
  if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
    output.push(node);
  }
  ts.forEachChild(node, (child) => collectClasses(ts, child, output));
}

function findOwnMember(ts, cls, targetName) {
  for (const member of cls.members) {
    if (getStaticPropertyName(ts, member.name) === targetName) return member;
  }
  return undefined;
}

function getStaticPropertyName(ts, nameNode) {
  if (!nameNode) return undefined;
  if (ts.isIdentifier(nameNode) || ts.isStringLiteralLike(nameNode) || ts.isNumericLiteral(nameNode)) {
    return nameNode.text;
  }
  if (ts.isComputedPropertyName(nameNode) && ts.isStringLiteralLike(nameNode.expression)) {
    return nameNode.expression.text;
  }
  return undefined;
}

function extractCallableMember(ts, member) {
  if (ts.isMethodDeclaration(member)) {
    if (member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) return undefined;
    return { parameters: member.parameters, body: member.body };
  }
  if (ts.isPropertyDeclaration(member) && member.initializer) {
    if (member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) return undefined;
    const init = unwrapExpression(ts, member.initializer);
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
      return { parameters: init.parameters, body: init.body };
    }
  }
  return undefined;
}

function extractSnapshotParamNames(ts, parameters) {
  const names = new Set();
  const second = parameters[1];
  if (!second) return names;
  collectBindingIdentifiers(ts, second.name, names);
  return names;
}

function collectBindingIdentifiers(ts, binding, output) {
  if (ts.isIdentifier(binding)) {
    output.add(binding.text);
  } else if (ts.isObjectBindingPattern(binding) || ts.isArrayBindingPattern(binding)) {
    for (const elem of binding.elements) {
      if (ts.isBindingElement(elem)) collectBindingIdentifiers(ts, elem.name, output);
    }
  }
}

function classOrDerivedUsesState(ts, cls, chain, derivedByBase) {
  const classesToScan = new Set(chain);
  for (const sub of derivedByBase.get(cls) ?? []) {
    classesToScan.add(sub);
  }
  for (const item of classesToScan) {
    for (const member of item.members) {
      if (getStaticPropertyName(ts, member.name) === "onRestore") continue;
      if (subtreeUsesStateOrSetState(ts, member)) return true;
    }
  }
  return false;
}

function subtreeUsesStateOrSetState(ts, root) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (isThisState(ts, node) || isThisSetState(ts, node)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function chainPreInitializesState(ts, chain) {
  for (const item of chain) {
    for (const member of item.members) {
      if (member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) continue;
      if (ts.isPropertyDeclaration(member)
        && getStaticPropertyName(ts, member.name) === "state"
        && member.initializer !== undefined) {
        return true;
      }
      if (ts.isConstructorDeclaration(member) && member.body && subtreeInitializesState(ts, member.body)) {
        return true;
      }
    }
  }
  return false;
}

function subtreeInitializesState(ts, root) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isClassExpression(node)) {
      return;
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if ((op === ts.SyntaxKind.EqualsToken
        || op === ts.SyntaxKind.QuestionQuestionEqualsToken
        || op === ts.SyntaxKind.BarBarEqualsToken) && isThisState(ts, node.left)) {
        found = true;
        return;
      }
    }
    if (ts.isCallExpression(node) && isThisSetState(ts, node.expression)) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function unwrapExpression(ts, expr) {
  let current = expr;
  while (
    ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isTypeAssertionExpression?.(current)
    || ts.isSatisfiesExpression?.(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isThisExpression(ts, expr) {
  return unwrapExpression(ts, expr).kind === ts.SyntaxKind.ThisKeyword;
}

function isThisProperty(ts, expr, propertyName) {
  const inner = unwrapExpression(ts, expr);
  if (ts.isPropertyAccessExpression(inner) && !inner.questionDotToken) {
    return isThisExpression(ts, inner.expression) && inner.name.text === propertyName;
  }
  if (ts.isElementAccessExpression(inner) && !inner.questionDotToken) {
    return isThisExpression(ts, inner.expression)
      && ts.isStringLiteralLike(inner.argumentExpression)
      && inner.argumentExpression.text === propertyName;
  }
  return false;
}

function isThisState(ts, expr) {
  return isThisProperty(ts, expr, "state");
}

function isThisSetState(ts, expr) {
  return isThisProperty(ts, expr, "setState");
}

function isStateOrAlias(ts, expr, uninitAliases) {
  const inner = unwrapExpression(ts, expr);
  if (isThisState(ts, inner)) return true;
  return ts.isIdentifier(inner) && uninitAliases.has(inner.text);
}

function isNullOrUndefinedLiteral(ts, expr) {
  const inner = unwrapExpression(ts, expr);
  return inner.kind === ts.SyntaxKind.NullKeyword
    || (ts.isIdentifier(inner) && inner.text === "undefined")
    || ts.isVoidExpression(inner);
}

function isTypeofState(ts, expr, uninitAliases) {
  const inner = unwrapExpression(ts, expr);
  return ts.isTypeOfExpression(inner) && isStateOrAlias(ts, inner.expression, uninitAliases);
}

function isUninitializedStateGuard(ts, expr, uninitAliases) {
  const inner = unwrapExpression(ts, expr);
  if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.ExclamationToken) {
    return isStateOrAlias(ts, inner.operand, uninitAliases);
  }
  if (ts.isBinaryExpression(inner)) {
    const op = inner.operatorToken.kind;
    if (op === ts.SyntaxKind.BarBarToken) {
      return isUninitializedStateGuard(ts, inner.left, uninitAliases);
    }
    if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken) {
      if ((isStateOrAlias(ts, inner.left, uninitAliases) && isNullOrUndefinedLiteral(ts, inner.right))
        || (isStateOrAlias(ts, inner.right, uninitAliases) && isNullOrUndefinedLiteral(ts, inner.left))) {
        return true;
      }
      if ((isTypeofState(ts, inner.left, uninitAliases) && ts.isStringLiteralLike(unwrapExpression(ts, inner.right)) && unwrapExpression(ts, inner.right).text === "undefined")
        || (isTypeofState(ts, inner.right, uninitAliases) && ts.isStringLiteralLike(unwrapExpression(ts, inner.left)) && unwrapExpression(ts, inner.left).text === "undefined")) {
        return true;
      }
    }
  }
  return false;
}

function isInitializedStateGuard(ts, expr, uninitAliases) {
  const inner = unwrapExpression(ts, expr);
  if (isStateOrAlias(ts, inner, uninitAliases)) return true;
  if (ts.isCallExpression(inner)
    && ts.isIdentifier(unwrapExpression(ts, inner.expression))
    && unwrapExpression(ts, inner.expression).text === "Boolean"
    && inner.arguments.length === 1
    && isStateOrAlias(ts, inner.arguments[0], uninitAliases)) {
    return true;
  }
  if (ts.isBinaryExpression(inner)) {
    const op = inner.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      return isInitializedStateGuard(ts, inner.left, uninitAliases);
    }
    if (op === ts.SyntaxKind.ExclamationEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken) {
      if ((isStateOrAlias(ts, inner.left, uninitAliases) && isNullOrUndefinedLiteral(ts, inner.right))
        || (isStateOrAlias(ts, inner.right, uninitAliases) && isNullOrUndefinedLiteral(ts, inner.left))) {
        return true;
      }
      if ((isTypeofState(ts, inner.left, uninitAliases) && ts.isStringLiteralLike(unwrapExpression(ts, inner.right)) && unwrapExpression(ts, inner.right).text === "undefined")
        || (isTypeofState(ts, inner.right, uninitAliases) && ts.isStringLiteralLike(unwrapExpression(ts, inner.left)) && unwrapExpression(ts, inner.left).text === "undefined")) {
        return true;
      }
    }
  }
  return false;
}

function isSuperOnRestoreCall(ts, callExpr) {
  const callee = unwrapExpression(ts, callExpr.expression);
  if (ts.isPropertyAccessExpression(callee)
    && unwrapExpression(ts, callee.expression).kind === ts.SyntaxKind.SuperKeyword
    && callee.name.text === "onRestore") {
    return true;
  }
  if (ts.isElementAccessExpression(callee)
    && unwrapExpression(ts, callee.expression).kind === ts.SyntaxKind.SuperKeyword
    && ts.isStringLiteralLike(callee.argumentExpression)
    && callee.argumentExpression.text === "onRestore") {
    return true;
  }
  if (ts.isPropertyAccessExpression(callee)
    && (callee.name.text === "call" || callee.name.text === "apply")
    && callExpr.arguments.length >= 1
    && isThisExpression(ts, callExpr.arguments[0])) {
    const target = unwrapExpression(ts, callee.expression);
    if (ts.isPropertyAccessExpression(target) && target.name.text === "onRestore") {
      const proto = unwrapExpression(ts, target.expression);
      if (ts.isPropertyAccessExpression(proto) && proto.name.text === "prototype") {
        return true;
      }
    }
  }
  return false;
}

function isObjectAssignOnThis(ts, callExpr) {
  const callee = unwrapExpression(ts, callExpr.expression);
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const owner = unwrapExpression(ts, callee.expression);
  if (!ts.isIdentifier(owner)) return false;
  if (owner.text === "Object" && callee.name.text === "assign" && callExpr.arguments.length >= 1) {
    return isThisExpression(ts, callExpr.arguments[0]);
  }
  if (owner.text === "Reflect" && callee.name.text === "set" && callExpr.arguments.length >= 1) {
    return isThisExpression(ts, callExpr.arguments[0]);
  }
  return false;
}

function isLogicOfThisCall(ts, callExpr) {
  const callee = unwrapExpression(ts, callExpr.expression);
  return ts.isIdentifier(callee)
    && callee.text === "logicOf"
    && callExpr.arguments.length === 1
    && isThisExpression(ts, callExpr.arguments[0]);
}

function joinState(a, b) {
  return a === b ? a : "maybe";
}

function locationOf(node, displayRoot) {
  const sf = node.getSourceFile();
  const pos = node.getStart(sf);
  const { line } = sf.getLineAndCharacterOfPosition(pos);
  const fullPath = realPath(resolve(sf.fileName));
  let shown = relative(displayRoot, fullPath);
  if (!shown || shown.startsWith("..") || isAbsolute(shown)) {
    shown = fullPath;
  }
  return { file: shown.replaceAll("\\", "/"), line: line + 1 };
}

function buildReadBeforeInitMessage(loc, helperNote) {
  const via = helperNote ? ` (${helperNote})` : "";
  return (
    `${ON_RESTORE_ERROR_CODE}: ${loc.file}:${loc.line}: onRestore reads this.state before it is initialized${via}. `
    + "Migration and recovery run onRestore on a fresh Room instance without calling onCreate first, "
    + "so this.state is undefined until restored. "
    + "Fix: call super.onRestore(context, snapshot, reason) before reading or modifying this.state "
    + "(or remove the onRestore override to use default JSON restore), "
    + "or decode snapshot.data and assign this.state = ... (and this.context = context) before reading this.state."
  );
}

function buildMissingInitMessage(loc) {
  return (
    `${ON_RESTORE_ERROR_CODE}: ${loc.file}:${loc.line}: onRestore overrides default checkpoint restore `
    + "without calling super.onRestore(context, snapshot, reason) or assigning this.state. "
    + "Migration and recovery run onRestore on a fresh Room instance without calling onCreate first, "
    + "so this.state remains undefined after restore. "
    + "Fix: call super.onRestore(context, snapshot, reason) at the start of onRestore "
    + "(or remove the onRestore override to use default JSON restore), "
    + "or decode snapshot.data and assign this.state = ... (and this.context = context)."
  );
}

function buildAdvisoryMessage(loc, detail) {
  return (
    `${ON_RESTORE_WARNING_CODE}: ${loc.file}:${loc.line}: ${detail}. `
    + "Verify that onRestore restores this.state via super.onRestore(context, snapshot, reason) "
    + "or snapshot.data before reading this.state."
  );
}

function analyzeOnRestoreFunction(ts, {
  fnInfo,
  memberNode,
  methodMap,
  superMethodMap,
  chain,
  displayRoot,
  snapshotParamNames,
  usesStateElsewhere,
  preInitializedState,
}) {
  const errors = [];
  const warnings = [];
  const errorKeys = new Set();
  const warningKeys = new Set();
  const normalReturns = [];

  const addError = (loc, message) => {
    const key = `${loc.file}:${loc.line}:${message}`;
    if (errorKeys.has(key)) return;
    errorKeys.add(key);
    errors.push({ code: ON_RESTORE_ERROR_CODE, file: loc.file, line: loc.line, message });
  };

  const addWarning = (loc, detail) => {
    const message = buildAdvisoryMessage(loc, detail);
    const key = `${loc.file}:${loc.line}:${detail}`;
    if (warningKeys.has(key)) return;
    warningKeys.add(key);
    warnings.push({ code: ON_RESTORE_WARNING_CODE, file: loc.file, line: loc.line, message });
  };

  const createEnv = (state, aliases = new Set(), usesSnapshot = false, uncertainty = null) => ({
    state,
    aliases: new Set(aliases),
    usesSnapshot,
    uncertainty,
    terminates: false,
  });

  const cloneEnv = (env) => ({
    state: env.state,
    aliases: new Set(env.aliases),
    usesSnapshot: env.usesSnapshot,
    uncertainty: env.uncertainty,
    terminates: env.terminates,
  });

  const mergeEnvs = (a, b) => {
    if (a.terminates && b.terminates) {
      return { ...cloneEnv(a), terminates: true };
    }
    if (a.terminates) return cloneEnv(b);
    if (b.terminates) return cloneEnv(a);
    const state = joinState(a.state, b.state);
    const aliases = new Set();
    for (const item of a.aliases) {
      if (b.aliases.has(item)) aliases.add(item);
    }
    const uncertainty = a.uncertainty ?? b.uncertainty
      ?? (state === "maybe" && a.state !== b.state
        ? "this.state is initialized only on some control-flow paths in onRestore"
        : null);
    return {
      state,
      aliases,
      usesSnapshot: a.usesSnapshot || b.usesSnapshot,
      uncertainty,
      terminates: false,
    };
  };

  const recordStateRead = (node, env, callSite) => {
    if (env.state === "initialized" || env.state === "preinitialized") return;
    const loc = callSite ? locationOf(callSite.node, displayRoot) : locationOf(node, displayRoot);
    if (env.state === "uninitialized") {
      let helperNote = "";
      if (callSite) {
        const innerLoc = locationOf(node, displayRoot);
        helperNote = `via helper method ${callSite.helperName} at ${innerLoc.file}:${innerLoc.line}`;
      }
      addError(loc, buildReadBeforeInitMessage(loc, helperNote));
      return;
    }
    addWarning(
      loc,
      env.uncertainty
        ?? "cannot statically confirm this.state is initialized before it is read in onRestore",
    );
  };

  const markInitialized = (env) => {
    env.state = "initialized";
    env.aliases.clear();
  };

  const markMaybe = (env, reason) => {
    if (env.state === "uninitialized") {
      env.state = "maybe";
      if (!env.uncertainty) env.uncertainty = reason;
    }
  };

  const checkSnapshotRef = (ident, env, activeSnapshotParams) => {
    if (activeSnapshotParams.has(ident.text) || ident.text === "arguments") {
      env.usesSnapshot = true;
    }
  };

  const visitBody = (body, env, ctx) => {
    if (ts.isBlock(body)) {
      for (const stmt of body.statements) {
        if (env.terminates) break;
        visitStatement(stmt, env, ctx);
      }
    } else {
      visitExpression(body, env, ctx, false);
    }
  };

  const visitStatement = (stmt, env, ctx) => {
    if (env.terminates) return;
    if (ts.isBlock(stmt)) {
      visitBody(stmt, env, ctx);
      return;
    }
    if (ts.isEmptyStatement(stmt) || ts.isFunctionDeclaration(stmt)
      || ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) {
      return;
    }
    if (ts.isExpressionStatement(stmt)) {
      visitExpression(stmt.expression, env, ctx, false);
      return;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer) continue;
        const init = unwrapExpression(ts, decl.initializer);
        if (ts.isIdentifier(decl.name)) {
          if (isStateOrAlias(ts, init, env.aliases)) {
            if (env.state === "uninitialized") env.aliases.add(decl.name.text);
          } else {
            env.aliases.delete(decl.name.text);
            visitExpression(decl.initializer, env, ctx, false);
          }
        } else if (isStateOrAlias(ts, init, env.aliases)) {
          recordStateRead(decl.initializer, env, ctx.callSite);
        } else {
          visitExpression(decl.initializer, env, ctx, false);
        }
      }
      return;
    }
    if (ts.isReturnStatement(stmt)) {
      if (stmt.expression) {
        if (isStateOrAlias(ts, stmt.expression, env.aliases)) {
          recordStateRead(stmt.expression, env, ctx.callSite);
        } else {
          visitExpression(stmt.expression, env, ctx, false);
        }
      }
      ctx.returns.push({
        node: stmt,
        env: cloneEnv(env),
      });
      env.terminates = true;
      return;
    }
    if (ts.isThrowStatement(stmt)) {
      if (stmt.expression) visitExpression(stmt.expression, env, ctx, false);
      env.terminates = true;
      return;
    }
    if (ts.isIfStatement(stmt)) {
      if (env.state === "uninitialized" && isUninitializedStateGuard(ts, stmt.expression, env.aliases)) {
        visitStatement(stmt.thenStatement, env, ctx);
        return;
      }
      if (env.state === "uninitialized" && isInitializedStateGuard(ts, stmt.expression, env.aliases)) {
        if (stmt.elseStatement) visitStatement(stmt.elseStatement, env, ctx);
        return;
      }
      visitExpression(stmt.expression, env, ctx, true);
      const thenEnv = cloneEnv(env);
      const elseEnv = cloneEnv(env);
      visitStatement(stmt.thenStatement, thenEnv, ctx);
      if (stmt.elseStatement) visitStatement(stmt.elseStatement, elseEnv, ctx);
      Object.assign(env, mergeEnvs(thenEnv, elseEnv));
      return;
    }
    if (ts.isSwitchStatement(stmt)) {
      visitExpression(stmt.expression, env, ctx, false);
      let hasDefault = false;
      const clauseEnvs = [];
      for (const clause of stmt.caseBlock.clauses) {
        if (ts.isDefaultClause(clause)) hasDefault = true;
        else visitExpression(clause.expression, env, ctx, false);
        const branchEnv = cloneEnv(env);
        for (const s of clause.statements) {
          if (branchEnv.terminates || ts.isBreakStatement(s)) break;
          visitStatement(s, branchEnv, ctx);
        }
        clauseEnvs.push(branchEnv);
      }
      if (!hasDefault) clauseEnvs.push(cloneEnv(env));
      if (clauseEnvs.length > 0) {
        let merged = clauseEnvs[0];
        for (let i = 1; i < clauseEnvs.length; i += 1) {
          merged = mergeEnvs(merged, clauseEnvs[i]);
        }
        Object.assign(env, merged);
      }
      return;
    }
    if (ts.isForStatement(stmt)) {
      if (stmt.initializer) {
        if (ts.isVariableDeclarationList(stmt.initializer)) {
          for (const decl of stmt.initializer.declarations) {
            if (decl.initializer) visitExpression(decl.initializer, env, ctx, false);
          }
        } else {
          visitExpression(stmt.initializer, env, ctx, false);
        }
      }
      if (stmt.condition) visitExpression(stmt.condition, env, ctx, true);
      const bodyEnv = cloneEnv(env);
      visitStatement(stmt.statement, bodyEnv, ctx);
      if (stmt.incrementor) visitExpression(stmt.incrementor, bodyEnv, ctx, false);
      const merged = mergeEnvs(cloneEnv(env), bodyEnv);
      merged.terminates = false;
      Object.assign(env, merged);
      return;
    }
    if (ts.isForOfStatement(stmt) || ts.isForInStatement(stmt)) {
      if (ts.isForOfStatement(stmt) && isStateOrAlias(ts, stmt.expression, env.aliases)) {
        recordStateRead(stmt.expression, env, ctx.callSite);
      } else {
        visitExpression(stmt.expression, env, ctx, false);
      }
      const bodyEnv = cloneEnv(env);
      visitStatement(stmt.statement, bodyEnv, ctx);
      const merged = mergeEnvs(cloneEnv(env), bodyEnv);
      merged.terminates = false;
      Object.assign(env, merged);
      return;
    }
    if (ts.isWhileStatement(stmt)) {
      if (env.state === "uninitialized" && isInitializedStateGuard(ts, stmt.expression, env.aliases)) {
        return;
      }
      visitExpression(stmt.expression, env, ctx, true);
      const bodyEnv = cloneEnv(env);
      visitStatement(stmt.statement, bodyEnv, ctx);
      const merged = mergeEnvs(cloneEnv(env), bodyEnv);
      merged.terminates = false;
      Object.assign(env, merged);
      return;
    }
    if (ts.isDoStatement(stmt)) {
      const bodyEnv = cloneEnv(env);
      visitStatement(stmt.statement, bodyEnv, ctx);
      if (!bodyEnv.terminates) visitExpression(stmt.expression, bodyEnv, ctx, true);
      Object.assign(env, bodyEnv);
      return;
    }
    if (ts.isTryStatement(stmt)) {
      const preTry = cloneEnv(env);
      const tryEnv = cloneEnv(env);
      visitBody(stmt.tryBlock, tryEnv, ctx);
      let afterTryCatch = tryEnv;
      if (stmt.catchClause) {
        const catchStart = createEnv(
          joinState(preTry.state, tryEnv.state),
          preTry.aliases,
          preTry.usesSnapshot || tryEnv.usesSnapshot,
          preTry.uncertainty ?? tryEnv.uncertainty,
        );
        visitBody(stmt.catchClause.block, catchStart, ctx);
        afterTryCatch = mergeEnvs(tryEnv, catchStart);
      }
      if (stmt.finallyBlock) {
        const finallyEnv = cloneEnv(afterTryCatch);
        finallyEnv.terminates = false;
        visitBody(stmt.finallyBlock, finallyEnv, ctx);
        finallyEnv.terminates = finallyEnv.terminates || afterTryCatch.terminates;
        Object.assign(env, finallyEnv);
      } else {
        Object.assign(env, afterTryCatch);
      }
      return;
    }
    if (ts.isLabeledStatement(stmt)) {
      visitStatement(stmt.statement, env, ctx);
      return;
    }
    ts.forEachChild(stmt, (child) => {
      if (ts.isExpression(child)) visitExpression(child, env, ctx, false);
    });
  };

  const visitExpression = (expr, env, ctx, inGuardCondition) => {
    if (!expr) return;
    if (ts.isIdentifier(expr)) {
      checkSnapshotRef(expr, env, ctx.snapshotParams);
      return;
    }
    if (
      ts.isParenthesizedExpression(expr)
      || ts.isAsExpression(expr)
      || ts.isNonNullExpression(expr)
      || ts.isTypeAssertionExpression?.(expr)
      || ts.isSatisfiesExpression?.(expr)
      || ts.isAwaitExpression(expr)
    ) {
      visitExpression(expr.expression, env, ctx, inGuardCondition);
      return;
    }
    if (ts.isTypeOfExpression(expr)) {
      if (!isStateOrAlias(ts, expr.expression, env.aliases)) {
        visitExpression(expr.expression, env, ctx, false);
      }
      return;
    }
    if (ts.isPrefixUnaryExpression(expr)) {
      if (expr.operator === ts.SyntaxKind.ExclamationToken && isStateOrAlias(ts, expr.operand, env.aliases)) {
        return;
      }
      visitExpression(expr.operand, env, ctx, false);
      return;
    }
    if (ts.isDeleteExpression(expr) || ts.isPostfixUnaryExpression(expr) || ts.isVoidExpression(expr)) {
      visitExpression(expr.expression ?? expr.operand, env, ctx, false);
      return;
    }
    if (ts.isPropertyAccessExpression(expr)) {
      if (isThisState(ts, expr)) return;
      if (isStateOrAlias(ts, expr.expression, env.aliases)) {
        if (!expr.questionDotToken) recordStateRead(expr, env, ctx.callSite);
        return;
      }
      visitExpression(expr.expression, env, ctx, false);
      return;
    }
    if (ts.isElementAccessExpression(expr)) {
      if (isThisState(ts, expr)) return;
      if (isStateOrAlias(ts, expr.expression, env.aliases)) {
        visitExpression(expr.argumentExpression, env, ctx, false);
        if (!expr.questionDotToken) recordStateRead(expr, env, ctx.callSite);
        return;
      }
      visitExpression(expr.expression, env, ctx, false);
      visitExpression(expr.argumentExpression, env, ctx, false);
      return;
    }
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.EqualsToken
        || op === ts.SyntaxKind.QuestionQuestionEqualsToken
        || op === ts.SyntaxKind.BarBarEqualsToken) {
        if (isThisState(ts, expr.left)) {
          if (isStateOrAlias(ts, expr.right, env.aliases)) recordStateRead(expr.right, env, ctx.callSite);
          else visitExpression(expr.right, env, ctx, false);
          markInitialized(env);
          return;
        }
        const unwrappedLeft = unwrapExpression(ts, expr.left);
        if (ts.isElementAccessExpression(unwrappedLeft) && isThisExpression(ts, unwrappedLeft.expression)
          && !ts.isStringLiteralLike(unwrappedLeft.argumentExpression)) {
          visitExpression(unwrappedLeft.argumentExpression, env, ctx, false);
          visitExpression(expr.right, env, ctx, false);
          markMaybe(env, "dynamic property assignment on this cannot be statically verified");
          return;
        }
        if ((ts.isObjectLiteralExpression(unwrappedLeft) || ts.isArrayLiteralExpression(unwrappedLeft))
          && isStateOrAlias(ts, expr.right, env.aliases)) {
          recordStateRead(expr.right, env, ctx.callSite);
          return;
        }
        if (ts.isIdentifier(unwrappedLeft)) {
          if (isStateOrAlias(ts, expr.right, env.aliases)) {
            if (env.state === "uninitialized") env.aliases.add(unwrappedLeft.text);
          } else {
            env.aliases.delete(unwrappedLeft.text);
            visitExpression(expr.right, env, ctx, false);
          }
          return;
        }
        visitExpression(expr.left, env, ctx, false);
        visitExpression(expr.right, env, ctx, false);
        return;
      }
      if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.EqualsEqualsToken
        || op === ts.SyntaxKind.ExclamationEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsToken) {
        if ((isStateOrAlias(ts, expr.left, env.aliases) && isNullOrUndefinedLiteral(ts, expr.right))
          || (isStateOrAlias(ts, expr.right, env.aliases) && isNullOrUndefinedLiteral(ts, expr.left))) {
          return;
        }
      }
      if (op === ts.SyntaxKind.QuestionQuestionToken && isStateOrAlias(ts, expr.left, env.aliases)) {
        visitExpression(expr.right, env, ctx, false);
        return;
      }
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (env.state === "uninitialized" && isInitializedStateGuard(ts, expr.left, env.aliases)) return;
        visitExpression(expr.left, env, ctx, true);
        const rhsEnv = cloneEnv(env);
        visitExpression(expr.right, rhsEnv, ctx, inGuardCondition);
        Object.assign(env, mergeEnvs(cloneEnv(env), rhsEnv));
        return;
      }
      if (op === ts.SyntaxKind.BarBarToken) {
        if (env.state === "uninitialized" && isUninitializedStateGuard(ts, expr.left, env.aliases)) return;
        visitExpression(expr.left, env, ctx, true);
        const rhsEnv = cloneEnv(env);
        visitExpression(expr.right, rhsEnv, ctx, inGuardCondition);
        Object.assign(env, mergeEnvs(cloneEnv(env), rhsEnv));
        return;
      }
      if (op === ts.SyntaxKind.InKeyword) {
        visitExpression(expr.left, env, ctx, false);
        if (isStateOrAlias(ts, expr.right, env.aliases)) recordStateRead(expr.right, env, ctx.callSite);
        else visitExpression(expr.right, env, ctx, false);
        return;
      }
      visitExpression(expr.left, env, ctx, false);
      visitExpression(expr.right, env, ctx, false);
      return;
    }
    if (ts.isConditionalExpression(expr)) {
      if (env.state === "uninitialized" && isUninitializedStateGuard(ts, expr.condition, env.aliases)) {
        visitExpression(expr.whenTrue, env, ctx, inGuardCondition);
        return;
      }
      if (env.state === "uninitialized" && isInitializedStateGuard(ts, expr.condition, env.aliases)) {
        visitExpression(expr.whenFalse, env, ctx, inGuardCondition);
        return;
      }
      visitExpression(expr.condition, env, ctx, true);
      const tEnv = cloneEnv(env);
      const fEnv = cloneEnv(env);
      visitExpression(expr.whenTrue, tEnv, ctx, inGuardCondition);
      visitExpression(expr.whenFalse, fEnv, ctx, inGuardCondition);
      Object.assign(env, mergeEnvs(tEnv, fEnv));
      return;
    }
    if (ts.isCallExpression(expr)) {
      visitCallExpression(expr, env, ctx);
      return;
    }
    if (ts.isNewExpression(expr)) {
      visitExpression(expr.expression, env, ctx, false);
      for (const arg of expr.arguments ?? []) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      return;
    }
    if (ts.isSpreadElement(expr) || ts.isSpreadAssignment(expr)) {
      if (isStateOrAlias(ts, expr.expression, env.aliases)) recordStateRead(expr.expression, env, ctx.callSite);
      else visitExpression(expr.expression, env, ctx, false);
      return;
    }
    if (ts.isObjectLiteralExpression(expr)) {
      for (const prop of expr.properties) {
        if (ts.isSpreadAssignment(prop)) {
          visitExpression(prop, env, ctx, false);
        } else if (ts.isPropertyAssignment(prop)) {
          if (ts.isComputedPropertyName(prop.name)) visitExpression(prop.name.expression, env, ctx, false);
          if (isStateOrAlias(ts, prop.initializer, env.aliases)) recordStateRead(prop.initializer, env, ctx.callSite);
          else visitExpression(prop.initializer, env, ctx, false);
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          if (isStateOrAlias(ts, prop.name, env.aliases)) recordStateRead(prop.name, env, ctx.callSite);
          else checkSnapshotRef(prop.name, env, ctx.snapshotParams);
        }
      }
      return;
    }
    if (ts.isArrayLiteralExpression(expr)) {
      for (const elem of expr.elements) {
        if (isStateOrAlias(ts, elem, env.aliases)) recordStateRead(elem, env, ctx.callSite);
        else visitExpression(elem, env, ctx, false);
      }
      return;
    }
    if (ts.isTemplateExpression(expr)) {
      for (const span of expr.templateSpans) {
        if (isStateOrAlias(ts, span.expression, env.aliases)) recordStateRead(span.expression, env, ctx.callSite);
        else visitExpression(span.expression, env, ctx, false);
      }
      return;
    }
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr) || ts.isClassExpression(expr)) {
      return;
    }
    ts.forEachChild(expr, (child) => {
      if (ts.isExpression(child)) visitExpression(child, env, ctx, false);
    });
  };

  const resolveSuperHelper = (methodName, fromOwnerIndex) => {
    for (let idx = fromOwnerIndex + 1; idx < chain.length; idx += 1) {
      for (const member of chain[idx].members) {
        if (getStaticPropertyName(ts, member.name) !== methodName) continue;
        const callable = extractCallableMember(ts, member);
        if (callable && callable.body) return { member, callable, ownerIndex: idx };
      }
    }
    return fromOwnerIndex === 0 ? superMethodMap.get(methodName) : undefined;
  };

  const inlineHelper = (helper, helperLabel, callExpr, env, ctx) => {
    const nextVisited = new Set(ctx.visitedHelpers);
    nextVisited.add(helperLabel);
    const helperReturns = [];
    const helperCtx = {
      depth: ctx.depth + 1,
      visitedHelpers: nextVisited,
      snapshotParams: new Set(),
      callSite: ctx.callSite ?? { node: callExpr, helperName: helperLabel },
      ownerIndex: helper.ownerIndex,
      returns: helperReturns,
    };
    const helperEnv = cloneEnv(env);
    helperEnv.aliases.clear();
    helperEnv.terminates = false;
    visitBody(helper.callable.body, helperEnv, helperCtx);

    const exitEnvs = helperReturns.map((item) => item.env);
    if (!helperEnv.terminates) {
      exitEnvs.push(helperEnv);
    }
    if (exitEnvs.length === 0) {
      env.terminates = true;
      return;
    }
    let merged = { ...cloneEnv(exitEnvs[0]), terminates: false };
    for (let i = 1; i < exitEnvs.length; i += 1) {
      merged = mergeEnvs(merged, { ...cloneEnv(exitEnvs[i]), terminates: false });
    }
    env.state = merged.state;
    env.usesSnapshot = env.usesSnapshot || merged.usesSnapshot;
    if (!env.uncertainty && merged.uncertainty) env.uncertainty = merged.uncertainty;
    if (env.state === "initialized") env.aliases.clear();
  };

  const visitCallExpression = (callExpr, env, ctx) => {
    const callee = unwrapExpression(ts, callExpr.expression);

    if (isSuperOnRestoreCall(ts, callExpr)) {
      for (const arg of callExpr.arguments) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      markInitialized(env);
      env.usesSnapshot = true;
      return;
    }

    if (ts.isPropertyAccessExpression(callee)
      && unwrapExpression(ts, callee.expression).kind === ts.SyntaxKind.SuperKeyword) {
      const methodName = callee.name.text;
      const isDeferred = DEFERRED_CALLBACK_METHODS.has(methodName);
      for (const arg of callExpr.arguments) {
        if (isDeferred && (ts.isArrowFunction(unwrapExpression(ts, arg)) || ts.isFunctionExpression(unwrapExpression(ts, arg)))) {
          continue;
        }
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      if (isDeferred || KNOWN_NON_INIT_ROOM_METHODS.has(methodName)) return;
      const helperKey = `super.${methodName}`;
      const helper = resolveSuperHelper(methodName, ctx.ownerIndex);
      if (helper && ctx.depth < MAX_HELPER_DEPTH && !ctx.visitedHelpers.has(helperKey)) {
        inlineHelper(helper, helperKey, callExpr, env, ctx);
        return;
      }
      markMaybe(env, `cannot statically verify whether super.${methodName}() initializes this.state`);
      return;
    }

    if (ts.isElementAccessExpression(callee)
      && unwrapExpression(ts, callee.expression).kind === ts.SyntaxKind.SuperKeyword) {
      visitExpression(callee.argumentExpression, env, ctx, false);
      for (const arg of callExpr.arguments) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      markMaybe(env, "dynamic super method call cannot be statically verified");
      return;
    }

    if (isThisSetState(ts, callee)) {
      for (const arg of callExpr.arguments) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      markInitialized(env);
      return;
    }

    if (ts.isIdentifier(callee) && callee.text === "Boolean" && callExpr.arguments.length === 1
      && isStateOrAlias(ts, callExpr.arguments[0], env.aliases)) {
      return;
    }

    if (isObjectAssignOnThis(ts, callExpr)) {
      for (let i = 1; i < callExpr.arguments.length; i += 1) {
        const arg = callExpr.arguments[i];
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      markMaybe(env, "dynamic Object.assign/Reflect.set on this cannot be statically verified");
      return;
    }

    if (ts.isPropertyAccessExpression(callee)
      && ts.isIdentifier(unwrapExpression(ts, callee.expression))
      && unwrapExpression(ts, callee.expression).text === "Object") {
      const mName = callee.name.text;
      if ((OBJECT_THROWS_ON_UNDEFINED_METHODS.has(mName) || mName === "assign")
        && callExpr.arguments.length >= 1
        && isStateOrAlias(ts, callExpr.arguments[0], env.aliases)) {
        recordStateRead(callExpr.arguments[0], env, ctx.callSite);
        for (let i = 1; i < callExpr.arguments.length; i += 1) {
          visitExpression(callExpr.arguments[i], env, ctx, false);
        }
        return;
      }
    }

    if (ts.isPropertyAccessExpression(callee) && isThisExpression(ts, callee.expression)) {
      const methodName = callee.name.text;
      const isDeferred = DEFERRED_CALLBACK_METHODS.has(methodName);
      for (const arg of callExpr.arguments) {
        if (isDeferred && (ts.isArrowFunction(unwrapExpression(ts, arg)) || ts.isFunctionExpression(unwrapExpression(ts, arg)))) {
          continue;
        }
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      if (isDeferred || KNOWN_NON_INIT_ROOM_METHODS.has(methodName)) return;
      const helper = methodMap.get(methodName);
      if (helper && ctx.depth < MAX_HELPER_DEPTH && !ctx.visitedHelpers.has(methodName)) {
        inlineHelper(helper, methodName, callExpr, env, ctx);
        return;
      }
      markMaybe(env, `cannot statically verify whether this.${methodName}() initializes this.state`);
      return;
    }

    if (ts.isElementAccessExpression(callee) && isThisExpression(ts, callee.expression)) {
      visitExpression(callee.argumentExpression, env, ctx, false);
      for (const arg of callExpr.arguments) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      markMaybe(env, "dynamic method call on this cannot be statically verified");
      return;
    }

    if (isLogicOfThisCall(ts, callExpr)) return;

    if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
      for (const arg of callExpr.arguments) {
        if (isStateOrAlias(ts, arg, env.aliases)) recordStateRead(arg, env, ctx.callSite);
        else visitExpression(arg, env, ctx, false);
      }
      const iifeEnv = cloneEnv(env);
      iifeEnv.terminates = false;
      visitBody(callee.body, iifeEnv, ctx);
      env.state = iifeEnv.state;
      env.usesSnapshot = env.usesSnapshot || iifeEnv.usesSnapshot;
      if (!env.uncertainty && iifeEnv.uncertainty) env.uncertainty = iifeEnv.uncertainty;
      return;
    }

    if (isStateOrAlias(ts, callee, env.aliases)) {
      recordStateRead(callee, env, ctx.callSite);
    } else {
      visitExpression(callee, env, ctx, false);
    }

    let passesThisExternally = false;
    const isSyncArrayCb = ts.isPropertyAccessExpression(callee)
      && SYNC_ARRAY_CALLBACK_METHODS.has(callee.name.text);

    for (const arg of callExpr.arguments) {
      const unwrappedArg = unwrapExpression(ts, arg);
      if (isThisExpression(ts, unwrappedArg)) {
        passesThisExternally = true;
        continue;
      }
      if (isStateOrAlias(ts, unwrappedArg, env.aliases)) {
        recordStateRead(arg, env, ctx.callSite);
        continue;
      }
      if (isSyncArrayCb && (ts.isArrowFunction(unwrappedArg) || ts.isFunctionExpression(unwrappedArg))) {
        const cbEnv = cloneEnv(env);
        cbEnv.terminates = false;
        visitBody(unwrappedArg.body, cbEnv, ctx);
        env.usesSnapshot = env.usesSnapshot || cbEnv.usesSnapshot;
        continue;
      }
      visitExpression(arg, env, ctx, false);
    }

    if (passesThisExternally) {
      markMaybe(env, "passing this to an external function cannot be statically verified");
    }
  };

  const initialState = preInitializedState ? "preinitialized" : "uninitialized";
  const env = createEnv(initialState);
  visitBody(fnInfo.body, env, {
    depth: 0,
    visitedHelpers: new Set(["onRestore"]),
    snapshotParams: snapshotParamNames,
    callSite: null,
    ownerIndex: 0,
    returns: normalReturns,
  });

  const exits = normalReturns.map((item) => ({
    node: item.node,
    state: item.env.state,
    usesSnapshot: item.env.usesSnapshot,
    uncertainty: item.env.uncertainty,
  }));
  if (!env.terminates) {
    exits.push({
      node: memberNode,
      state: env.state,
      usesSnapshot: env.usesSnapshot,
      uncertainty: env.uncertainty,
    });
  }

  if (errors.length === 0 && exits.length > 0) {
    const memberLoc = locationOf(memberNode, displayRoot);
    const allUninitialized = exits.every((exit) => exit.state === "uninitialized");
    const anyUninitialized = exits.some((exit) => exit.state === "uninitialized");
    const anyMaybe = exits.some((exit) => exit.state === "maybe");
    const allSafeState = exits.every((exit) => exit.state === "initialized" || exit.state === "preinitialized");
    const anyUsesSnapshot = exits.some((exit) => exit.usesSnapshot);

    if (allUninitialized) {
      if (usesStateElsewhere) {
        addError(memberLoc, buildMissingInitMessage(memberLoc));
      } else {
        addWarning(
          memberLoc,
          "onRestore overrides default checkpoint restore without calling super.onRestore or assigning this.state",
        );
      }
    } else if (anyUninitialized || anyMaybe) {
      const sample = exits.find((exit) => exit.state !== "initialized" && exit.state !== "preinitialized");
      const warnLoc = sample ? locationOf(sample.node, displayRoot) : memberLoc;
      addWarning(
        warnLoc,
        sample?.uncertainty
          ?? "this.state is not initialized on every normal return path in onRestore",
      );
    } else if (allSafeState && !anyUsesSnapshot) {
      addWarning(
        memberLoc,
        preInitializedState
          ? "this.state is pre-initialized in a field or constructor, but onRestore never reads snapshot or calls super.onRestore, so migrated checkpoint state may be discarded"
          : "onRestore assigns this.state without reading snapshot, so migrated checkpoint state will be discarded",
      );
    }
  }

  return { errors, warnings };
}

function main() {
  const payloadPath = process.argv[2];
  if (!payloadPath) {
    process.stderr.write("Usage: node on_restore_guard.mjs <request.json>\n");
    process.exit(2);
  }
  const request = JSON.parse(readFileSync(payloadPath, "utf8"));
  const require = createRequire(import.meta.url);
  const ts = require(request.tsPath);
  const result = analyzeOnRestoreFiles(ts, {
    files: request.files,
    displayRoot: request.displayRoot,
    sdkRoot: request.sdkRoot || undefined,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main();
