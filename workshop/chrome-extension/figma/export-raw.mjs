import { readNetwork, networkPaths, glyphPath } from './vector-reader.mjs';

/** 导出与现有 raw 输入相同的节点结构，保留 Chrome 来源与缺口，不伪装成插件快照。 */
export async function exportRaw(decoded) {
  const styles = {}, components = {}, gaps = [];
  const gapKeys = new Set();
  const geometryStats = {commandPathNodes:0,networkPathNodes:0,missingPathNodes:0};
  const assets = new Map(decoded.message.nodeChanges.filter(n=>n.key).map(n=>[n.key,n]));
  const blobs = decoded.message.blobs || [];
  const id = node => node.id.includes(';') ? `I${node.id}` : node.id;
  const addGap = (nodeId,field,reason) => {
    const key = `${nodeId}\u0000${field}\u0000${reason}`;
    if (!gapKeys.has(key)) { gapKeys.add(key); gaps.push({nodeId,field,reason}); }
  };
  const blob = index => {
    const bytes = blobs[index]?.bytes;
    if (!(bytes instanceof Uint8Array)) throw new Error(`缺少二进制块 ${index}`);
    return bytes;
  };
  const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
  const scaleMatrix=value=>[value,0,0,value,0,0];
  const matrix=t=>t&&['m00','m10','m01','m11','m02','m12'].every(k=>Number.isFinite(t[k]))?['m00','m10','m01','m11','m02','m12'].map(k=>t[k]):null;
  const windingRule = value => ['ODD','EVENODD','evenodd'].includes(value) ? 'EVENODD' : 'NONZERO';
  const pathTransform = (x,y) => [[x,0,0],[0,y,0]];
  const meaningfulPaint = n => [...(n.fillPaints || []),...(n.strokePaints || [])].some(p=>p.visible!==false) || (n.effects || []).some(e=>e.visible!==false);
  function commandGeometry(entries,nodeId,field) {
    if (!Array.isArray(entries) || !entries.length) return null;
    try {
      const paths = entries.map(entry => {
        const path = glyphPath(blob(entry.commandsBlob));
        if (!path) throw new Error(`空路径块 ${entry.commandsBlob}`);
        return {path,windingRule:windingRule(entry.windingRule)};
      });
      geometryStats.commandPathNodes += 1;
      return paths;
    } catch (error) {
      addGap(nodeId,field,error.message);
      return null;
    }
  }
  function networkGeometry(n,nodeId) {
    const source = n.vectorData;
    if (source?.vectorNetworkBlob === undefined) return null;
    try {
      const size = source.normalizedSize;
      if (!(size?.x>0) || !(size?.y>0) || !(n.size?.x>0) || !(n.size?.y>0)) throw new Error('矢量网络缺少可用尺寸');
      const transform = pathTransform(n.size.x/size.x,n.size.y/size.y);
      const paths = networkPaths(readNetwork(blob(source.vectorNetworkBlob))).map(item => ({
        path:item.d,windingRule:windingRule(item.rule),transform,styleId:item.styleID || undefined
      }));
      if (!paths.length || paths.some(item=>!item.path)) throw new Error('矢量网络没有可导出的路径');
      geometryStats.networkPathNodes += 1;
      return paths;
    } catch (error) {
      addGap(nodeId,'vector-geometry',error.message);
      return null;
    }
  }
  function portableGeometry(node) {
    const n = node.raw, nodeId = id(node);
    let fillGeometry = commandGeometry(n.fillGeometry,nodeId,'fill-geometry');
    const strokeGeometry = commandGeometry(n.strokeGeometry,nodeId,'stroke-geometry');
    if (!fillGeometry && n.type === 'VECTOR') fillGeometry = networkGeometry(n,nodeId);
    const reconstructableBoolean = n.type === 'BOOLEAN_OPERATION' && n.booleanOperation && node.children.length>0;
    const pathSensitive = ['VECTOR','BOOLEAN_OPERATION'].includes(n.type) || n.mask === true;
    if (pathSensitive && meaningfulPaint(n) && !fillGeometry && !strokeGeometry && !reconstructableBoolean) {
      geometryStats.missingPathNodes += 1;
      addGap(nodeId,'vector-geometry','可见矢量或蒙版缺少可导出的路径');
    }
    return {fillGeometry,strokeGeometry};
  }
  function paint(p) {
    const key=p.colorVar?.value?.alias?.assetRef?.key;
    const value={...p};
    if(key)value.boundVariables={color:{type:'VARIABLE_ALIAS',id:key}};
    if(p.stops)value.gradientStops=p.stops;
    return value;
  }
  function convert(node,parent=[1,0,0,1,0,0],root=false,inheritedScale=1) {
    const n=node.raw, rawTransform=root?[1,0,0,1,0,0]:matrix(n.transform);
    const t=rawTransform && inheritedScale!==1 ? mul(scaleMatrix(inheritedScale),rawTransform) : rawTransform;
    const absolute=t?mul(parent,t):null;
    let box;
    if(absolute && n.size){const points=[[0,0],[n.size.x,0],[n.size.x,n.size.y],[0,n.size.y]].map(([x,y])=>[absolute[0]*x+absolute[2]*y+absolute[4],absolute[1]*x+absolute[3]*y+absolute[5]]);const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);box={x:Math.min(...xs),y:Math.min(...ys),width:Math.max(...xs)-Math.min(...xs),height:Math.max(...ys)-Math.min(...ys)};}
    if(!box)addGap(id(node),'geometry','缺少明确尺寸或变换');
    const geometry = portableGeometry(node);
    const document={id:id(node),name:n.name,type:n.type==='ROUNDED_RECTANGLE'?'RECTANGLE':n.type==='SYMBOL'?'COMPONENT':n.type,
      exportSettings:Array.isArray(n.exportSettings)&&n.exportSettings.length?n.exportSettings:undefined,
      visible:n.visible,opacity:n.opacity,blendMode:n.blendMode ?? n.mixBlendMode,size:n.size,absoluteBoundingBox:box,
      relativeTransform:t?[[t[0],t[2],t[4]],[t[1],t[3],t[5]]]:undefined,
      fills:n.fillPaints?.map(paint),strokes:n.strokePaints?.map(paint),strokeWeight:n.strokeWeight,strokeAlign:n.strokeAlign,
      strokeCap:n.strokeCap,strokeJoin:n.strokeJoin,dashPattern:n.dashPattern,individualStrokeWeights:n.individualStrokeWeights,
      fillGeometry:geometry.fillGeometry,strokeGeometry:geometry.strokeGeometry,booleanOperation:n.booleanOperation,isMask:n.mask,maskType:n.maskType,
      vectorStyleOverrides:n.vectorData?.styleOverrideTable,
      cornerRadius:n.cornerRadius,effects:n.effects,clipsContent:n.frameMaskDisabled===undefined?undefined:!n.frameMaskDisabled,
      constraints:n.horizontalConstraint||n.verticalConstraint?{horizontal:n.horizontalConstraint,vertical:n.verticalConstraint}:undefined,
      layoutSizingHorizontal:n.layoutSizingHorizontal,layoutSizingVertical:n.layoutSizingVertical,layoutGrow:n.layoutGrow,
      layoutAlign:n.layoutAlign,layoutPositioning:n.layoutPositioning,layoutWrap:n.layoutWrap,
      minWidth:n.minWidth,maxWidth:n.maxWidth,minHeight:n.minHeight,maxHeight:n.maxHeight};
    if(n.rectangleCornerRadiiIndependent)document.rectangleCornerRadii=[n.rectangleTopLeftCornerRadius,n.rectangleTopRightCornerRadius,n.rectangleBottomRightCornerRadius,n.rectangleBottomLeftCornerRadius];
    if(n.stackMode && ['HORIZONTAL','VERTICAL'].includes(n.stackMode))Object.assign(document,{
      layoutMode:n.stackMode,itemSpacing:n.stackSpacing,paddingTop:n.stackVerticalPadding ?? n.stackPadding,paddingBottom:n.stackPaddingBottom ?? n.stackVerticalPadding ?? n.stackPadding,
      paddingLeft:n.stackHorizontalPadding ?? n.stackPadding,paddingRight:n.stackPaddingRight ?? n.stackHorizontalPadding ?? n.stackPadding,
      primaryAxisAlignItems:n.stackPrimaryAlignItems,counterAxisAlignItems:n.stackCounterAlignItems});
    if(n.type==='TEXT') {
      const styleKey=n.styleIdForText?.assetRef?.key;
      if(styleKey){document.styles={text:styleKey};const source=assets.get(styleKey);if(source)styles[styleKey]={key:styleKey,name:source.name,styleType:'TEXT'};else addGap(id(node),'text-style',`缺少样式定义 ${styleKey}`);}
      const fontMeta=n.derivedTextData?.fontMetaData?.[0];
      const line=n.lineHeight;
      const lineHeight=line?.units==='PIXELS'?line.value:line?.units==='PERCENT'?line.value/100*n.fontSize:line?.units==='RAW'?line.value*n.fontSize:undefined;
      Object.assign(document,{characters:n.textData?.characters,style:{fontFamily:n.fontName?.family,fontStyle:n.fontName?.style,fontPostScriptName:n.fontName?.postscript,fontSize:n.fontSize,fontWeight:fontMeta?.fontWeight,
        lineHeightPx:lineHeight,letterSpacing:n.letterSpacing?.units==='PIXELS'?n.letterSpacing.value:n.letterSpacing?.units==='PERCENT'?n.letterSpacing.value/100*n.fontSize:undefined,
        paragraphSpacing:n.paragraphSpacing,textAlignHorizontal:n.textAlignHorizontal,textAlignVertical:n.textAlignVertical,textAutoResize:n.textAutoResize,
        textTruncation:n.derivedTextData?.truncationStartIndex>=0?'ENDING':undefined,maxLines:n.maxLines},
        lineTypes:n.derivedTextData?.lineTypes,characterStyleOverrides:n.textData?.characterStyleIDs,styleOverrideTable:n.textData?.styleOverrideTable});
    }
    if(node.component){document.componentId=node.component.masterId;components[node.component.masterId]={name:node.component.masterName};}
    let childScale=1;
    if(n.type==='INSTANCE' && n.symbolData?.uniformScaleFactor !== undefined) {
      const value=n.symbolData.uniformScaleFactor;
      if(Number.isFinite(value) && value>0) childScale=value;
      else addGap(id(node),'instance-scale','组件缩放值无效');
    }
    document.children=node.children.map(child=>convert(child,absolute || parent,false,childScale));
    return document;
  }
  const nodes=Object.fromEntries(decoded.roots.map(root=>[root.id,{document:convert(root,undefined,true),styles,components}]));
  // 轮廓可能在尺寸不变时发生变化，版本标识也必须覆盖二进制几何，避免复用旧分析结果。
  const geometry=new Uint8Array(blobs.reduce((size,blob)=>size+4+(blob.bytes?.length || 0),0));
  const view=new DataView(geometry.buffer);let offset=0;
  for(const blob of blobs){const bytes=blob.bytes || new Uint8Array();view.setUint32(offset,bytes.length,true);offset+=4;geometry.set(bytes,offset);offset+=bytes.length;}
  const bytesHash=await crypto.subtle.digest('SHA-256',geometry);
  const geometrySHA256=[...new Uint8Array(bytesHash)].map(b=>b.toString(16).padStart(2,'0')).join('');
  const raw={name:'Chrome clipboard local capture',fileKey:decoded.source.fileKey,nodes,
    chromeEvidence:{kind:'figma-clipboard',coordinateSpace:'selected-root',geometrySHA256,containerVersion:decoded.version,materialization:decoded.materialization,
      colors:decoded.colors,fonts:decoded.fonts,bindings:decoded.bindings,geometry:geometryStats,gaps,cloudVersionKnown:false}};
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(raw)));
  raw.version='local-'+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  // Preserve the source position for smart sibling matching only. Document
  // coordinates and the content hash stay relative to the selected root.
  if(decoded.roots.length===1){
    const node=decoded.roots[0].raw,m=matrix(node.transform)
    if(m&&m[0]===1&&m[1]===0&&m[2]===0&&m[3]===1&&node.size)
      raw.canvasBox={x:m[4],y:m[5],width:node.size.x,height:node.size.y}
  }
  return raw;
}
