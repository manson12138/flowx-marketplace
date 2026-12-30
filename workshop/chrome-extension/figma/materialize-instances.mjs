const idOf = value => `${value.sessionID}:${value.localID}`;
const identity = node => idOf(node.overrideKey || node.guid);

/** 恢复实例子树，保留主组件来源、覆盖路径和缺口。 */
export function materializeRoots(rootIds, index, children) {
  const issues = [], nodes = [], expanded = [], slots = [], scaled = [];
  const definitions = new Map();
  for (const node of index.values()) for (const definition of node.componentPropDefs || []) definitions.set(idOf(definition.id),definition);
  function property(definition, seen = new Set()) {
    if (!definition || seen.has(definition)) return undefined;
    seen.add(definition);
    return definition.varValue?.value || definition.initialValue || property(definitions.get(definition.parentPropDefId && idOf(definition.parentPropDefId)),seen);
  }
  function values(master, instance) {
    const result = new Map();
    for (const definition of master.componentPropDefs || []) result.set(idOf(definition.id),property(definition));
    for (const assignment of instance.componentPropAssignments || []) result.set(idOf(assignment.defID),assignment.varValue?.value || assignment.value);
    return result;
  }
  function context(instance) {
    const patches = new Map();
    for (const patch of [...(instance.symbolData?.symbolOverrides || []),...(instance.derivedSymbolData || [])]) {
      const path = patch.guidPath?.guids?.map(idOf).join('/');
      if (!path) continue;
      patches.set(path,{...(patches.get(path) || {}),...patch});
    }
    return {patches,prefix:[]};
  }
  function merged(source, contexts) {
    const raw = {...source};
    for (const ctx of contexts) Object.assign(raw,ctx.patches.get([...ctx.prefix,identity(source)].join('/')) || {});
    return raw;
  }
  function build(sourceId, contexts=[], prefix='', stack=[], props=new Map(), depth=0) {
    if (depth > 120) throw new Error('实例层级过深');
    const source = index.get(sourceId);
    if (!source) throw new Error(`缺少节点 ${sourceId}`);
    let raw = merged(source,contexts);
    let slotTarget = null; // 只在组件参数明确指定内容时替换槽位。
    const id = prefix ? `${prefix};${sourceId}` : sourceId;
    // 组件参数对显隐的控制不是普通 visible 字段，需要在实例自己的参数表中求值。
    for (const reference of raw.componentPropRefs || []) {
      const value = props.get(idOf(reference.defID));
      if (reference.componentPropNodeField === 'VISIBLE' && typeof value?.boolValue === 'boolean') raw = {...raw,visible:value.boolValue};
    }
    for (const entry of raw.parameterConsumptionMap?.entries || []) {
      const reference = entry.variableData?.value?.propRefValue?.defId;
      const value = reference && props.get(idOf(reference));
      if (entry.variableField === 'VISIBLE' && typeof value?.boolValue === 'boolean') raw = {...raw,visible:value.boolValue};
      if (entry.variableField === 'SLOT_CONTENT_ID' && value?.slotContentIdValue?.guid) {
        const target = value.slotContentIdValue.guid;
        // 全 F 的编号代表继续使用组件默认内容，不是一个丢失节点。
        if (target.sessionID !== 4294967295 || target.localID !== 4294967295) slotTarget = idOf(target);
      }
      if (['OVERRIDDEN_SYMBOL_ID','SYMBOL_ID'].includes(entry.variableField) && value?.symbolIdValue?.guid) raw = {...raw,overriddenSymbolID:value.symbolIdValue.guid};
    }
    let childIds = children.get(sourceId) || [], childContexts = contexts, childPrefix = prefix, nextStack = stack, childProps = props;
    let component = null;
    if (raw.type === 'INSTANCE') {
      const target = raw.overriddenSymbolID || raw.symbolData?.symbolID;
      const masterId = target && idOf(target), master = index.get(masterId);
      if (!master || stack.includes(masterId)) {
        issues.push({nodeId:id,kind:'instance-definition',reason:master?'组件循环引用':`缺少主组件 ${masterId || ''}`});
      } else {
        const own = context(raw);
        const rootPatch = own.patches.get(identity(master)) || {};
        if(raw.overriddenSymbolID && raw.symbolData?.symbolID && idOf(raw.overriddenSymbolID)!==idOf(raw.symbolData.symbolID)) {
          // 更换主组件后，旧实例中缓存的颜色和轮廓不能盖回新组件；明确的使用处覆盖仍优先。
          const kept={...raw};
          for(const field of ['fillPaints','strokePaints','fillGeometry','strokeGeometry','effects','cornerRadius','rectangleTopLeftCornerRadius','rectangleTopRightCornerRadius','rectangleBottomLeftCornerRadius','rectangleBottomRightCornerRadius']) delete kept[field];
          raw={...master,...rootPatch,...kept,guid:source.guid,type:'INSTANCE'};
          for(const ctx of contexts)Object.assign(raw,ctx.patches.get([...ctx.prefix,identity(source)].join('/')) || {});
        } else raw = {...master,...rootPatch,...raw,guid:source.guid,type:'INSTANCE'};
        childContexts = [own,...contexts.map(ctx=>({...ctx,prefix:[...ctx.prefix,identity(source)]}))];
        childPrefix = id; childIds = children.get(masterId) || []; nextStack = [...stack,masterId]; childProps=values(master,raw);
        component = {masterId,masterName:master.name,sourceId,overrideIdentity:identity(source)};
        const uniformScaleFactor=raw.symbolData?.uniformScaleFactor ?? 1;
        if (uniformScaleFactor !== 1) scaled.push({nodeId:id,scale:uniformScaleFactor});
        expanded.push({nodeId:id,masterId});
      }
    }
    let slot = null;
    if (slotTarget) {
      const replacement = index.get(slotTarget);
      if (!replacement || nextStack.includes(`slot:${slotTarget}`)) {
        issues.push({nodeId:id,kind:'slot-content',reason:replacement?'槽位循环引用':`缺少槽位内容 ${slotTarget}`});
      } else {
        // 槽位是替换，不是追加。空槽位也必须清掉原来的默认按钮。
        // 新内容的尺寸与位置来自复制载荷，不能沿用默认图标的布局。
        raw = {...raw,...replacement,guid:raw.guid,parentIndex:raw.parentIndex};
        childIds = children.get(slotTarget) || [];
        childPrefix = `${id};${slotTarget}`;
        nextStack = [...nextStack,`slot:${slotTarget}`];
        slot = {sourceId:slotTarget,replacesSourceId:sourceId};
        slots.push({nodeId:id,...slot,childCount:childIds.length});
      }
    }
    const node = {id,type:raw.type,name:raw.name,raw,sourceId,component,slot,children:[]};
    nodes.push(node);
    node.children = childIds.map(child=>build(child,childContexts,childPrefix,nextStack,childProps,depth+1));
    return node;
  }
  return {roots:rootIds.map(id=>build(id)),nodes,issues,expanded,slots,scaled};
}
