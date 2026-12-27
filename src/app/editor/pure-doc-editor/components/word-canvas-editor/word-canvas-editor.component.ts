import type { DocFloatingArtwork, DocumentLayoutConfig, DocumentViewMode, StyleTemplate } from '../../models/word-document.model';
import type { RemoteDocCursor } from '../../../../core/collab/doc-yjs-adapter';
import type { CanvasSceneData } from '../../../pure-canvas-editor/engine/canvas-model';
import type { SerializedDocSectionModel } from '../../models/word-editor-state.model';
import {AfterViewInit,ChangeDetectionStrategy,ChangeDetectorRef,Component,ElementRef,OnDestroy,computed,effect,inject,input,linkedSignal,output,signal,untracked,viewChild} from '@angular/core';
import {CanvasAccessibleBlock,CanvasEditSession,CanvasImageHit,CanvasLatexFormulaHit,CanvasTableBorderHit,CanvasTocEntryHit} from '../../engine/canvas-edit-session';
import {CanvasPerfReport} from '../../engine/canvas-perf';
import {CanvasPageSurfaceDirective} from '../../engine/canvas-page-surface.directive';
import {PageDecoration,PageDisplayList,RegionRichLine} from '../../engine/canvas-page-renderer';
import {attachCanvasPdfNavigation} from '../../engine/canvas-pdf-links';
import {RegionEditState,applyRegionRunColor,createRegionEditState,deleteRegion,insertRegionText,moveRegionCaret,parseRegionHtmlToLines,regionLinesPlainText,selectAllRegion,serializeRegionLinesToHtml,setRegionAlignment,splitRegionLine,toggleRegionStyle} from '../../engine/canvas-region-model';
import {PageGeometry} from '../../engine/document-layout';
import {DocumentSelection} from '../../engine/document-model';
import {ResolvedLayoutStyle} from '../../engine/model-layout';
import {DocumentPage} from '../../models/word-document.model';
import {caretForPosition} from '../../engine/canvas-caret';
import {clipboardTableHtml} from '../../../../shared/utils/clipboard-table';
import {hasRichClipboardFormatting,sanitizeClipboardHtml} from '../../../../shared/utils/clipboard-rich-html';
import {ProofreadingService} from '../../../../core/services/proofreading.service';
import {I18nService} from '../../../../core/services/i18n.service';
import {resolveDocumentPageSections, type ResolvedPageSectionInfo} from '../../utils/page-section-layout';
import {stripCommentMarkersFromNodes} from '../../utils/document-review';
import {DocumentCanvasEngine} from '../../engine/document-engine';
import {WordFloatingArtworkComponent} from '../word-floating-artwork/word-floating-artwork.component';
import {WordLiveChartOverlayComponent} from '../word-live-chart-overlay/word-live-chart-overlay.component';

function findNodeSheetId(root: unknown, nodeId: string): string | null {
  if (!root || typeof root !== 'object') return null;
  const docRoots = (root as { roots?: unknown[] }).roots;
  const stack: unknown[] = Array.isArray(docRoots) ? [...docRoots] : [root];
  while (stack.length) {
    const cur = stack.pop() as { id?: string; attributes?: Record<string, string>; children?: unknown[] } | null;
    if (!cur || typeof cur !== 'object') continue;
    if (cur.id === nodeId) {
      return cur.attributes?.['data-weave-sheet-id'] ?? null;
    }
    if (Array.isArray(cur.children)) {
      for (let i = cur.children.length - 1; i >= 0; i--) stack.push(cur.children[i]);
    }
  }
  return null;
}

function savedSheetHasChart(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  const sheets = (state as { sheets?: Array<{ charts?: unknown[] }> }).sheets;
  if (!Array.isArray(sheets)) return false;
  return sheets.some((s) => Array.isArray(s?.charts) && s.charts.length > 0);
}

@Component({
  selector: 'app-word-canvas-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CanvasPageSurfaceDirective, WordFloatingArtworkComponent, WordLiveChartOverlayComponent],
  templateUrl: './word-canvas-editor.component.html',
  styleUrl: './word-canvas-editor.component.css',
})
export class WordCanvasEditorComponent implements AfterViewInit,OnDestroy {
 readonly pages=input.required<DocumentPage[]>();
 readonly geometry=input.required<PageGeometry>();
 readonly defaults=input<Partial<ResolvedLayoutStyle>>({});
 readonly scale=input(1);
 readonly readOnly=input(false);
 readonly headingNumbering=input(false);
 readonly styleTemplate=input<StyleTemplate|undefined>(undefined);
 readonly enabled=input(true);
 readonly language=input('es');
 readonly inputLabel=input('Área de edición');
 readonly pageLabel=input('Página');
 readonly ofLabel=input('de');
 readonly layoutConfig=input<DocumentLayoutConfig|undefined>(undefined);
 readonly viewMode=input<DocumentViewMode>('print');
 readonly pageMovement=input<'vertical'|'sideBySide'>('vertical');
 readonly showGridlines=input(false);
 readonly continuous=input(false);
 readonly embedded=input(false);
 readonly modelSections=input<SerializedDocSectionModel[]|undefined>(undefined);
 readonly darkSheet=input(false);
 readonly trackChangesEnabled=input(false);
 readonly hideComments=input(false);
 readonly floatingArtwork=input<DocFloatingArtwork[]>([]);
 readonly selectedArtworkId=input<string|null>(null);
 readonly drawings=input<Record<string,CanvasSceneData>>({});
 readonly embeddedSheets=input<Record<string,unknown>>({});
 readonly remoteCursors=input<RemoteDocCursor[]>([]);
 readonly changed=output<DocumentPage[]>();
 readonly checkpoint=output<void>();
 readonly history=output<boolean>();
 readonly activePage=output<number>();
 readonly selectionChange=output<void>();
 readonly sessionReady=output<void>();
 readonly tocNavigate=output<CanvasTocEntryHit>();
 readonly latexEdit=output<CanvasLatexFormulaHit>();
 readonly linkClick=output<string>();
 readonly deletePage=output<number>();
 readonly imageDrop=output<{file:File;pageIndex:number}>();
 readonly tableContextMenu=output<{clientX:number;clientY:number;pageIndex:number}>();
 readonly headerFooterChange=output<{headerHtml?:string;footerHtml?:string;differentFirstPage?:boolean;pageIndex?:number}>();
 readonly selectArtwork=output<string|null>();
 readonly beginArtworkChange=output<void>();
 readonly updateArtwork=output<{id:string;geometry:Pick<DocFloatingArtwork,'x'|'y'|'width'|'height'>}>();
 readonly endArtworkChange=output<void>();
 readonly removeArtwork=output<string>();
 readonly editArtwork=output<DocFloatingArtwork>();
 readonly editDrawing=output<{drawingId:string;nodeId:string}>();
 readonly editChart=output<string>();
 readonly proxy=viewChild<ElementRef<HTMLTextAreaElement>>('proxy');
 readonly regionContainer=viewChild<ElementRef<HTMLElement>>('regionContainer');
 session?:CanvasEditSession;
 readonly visiblePages=signal<{page:PageDisplayList;index:number;top:number;left:number;badge:string}[]>([]);
 private readonly layoutVersion=signal(0);
 readonly visibleArtwork=computed(()=>{
  const visibleIdx=new Set(this.visiblePages().map(slot=>slot.index));
  return this.floatingArtwork().filter(item=>visibleIdx.has(item.pageIndex));
 });
 readonly remoteCursorOverlays=computed(()=>{
  this.layoutVersion();
  const cursors=this.remoteCursors();
  const pages=this.session?.displayLists??[];
  if(!cursors.length||!pages.length)return [];
  const z=this.scale();
  const out:{clientId:number;name:string;color:string;top:number;left:number;height:number}[]=[];
  for(const cursor of cursors){
   const startIdx=cursor.pageIndex!==undefined&&cursor.pageIndex>=0&&cursor.pageIndex<pages.length?cursor.pageIndex:0;
   let placed=false;
   for(let i=startIdx;i<pages.length;i++){
    const caret=caretForPosition(pages[i],{nodeId:cursor.nodeId,offset:cursor.offset});
    if(caret){
     out.push({
      clientId:cursor.clientId,
      name:cursor.name,
      color:cursor.color,
      top:this.pageTopFor(i)+caret.top*z,
      left:this.pageLeftFor(i)+caret.x*z,
      height:Math.max(14,caret.height*z),
     });
     placed=true;
     break;
    }
   }
   if(!placed&&startIdx>0){
    for(let i=0;i<startIdx;i++){
     const caret=caretForPosition(pages[i],{nodeId:cursor.nodeId,offset:cursor.offset});
     if(caret){
      out.push({
       clientId:cursor.clientId,
       name:cursor.name,
       color:cursor.color,
       top:this.pageTopFor(i)+caret.top*z,
       left:this.pageLeftFor(i)+caret.x*z,
       height:Math.max(14,caret.height*z),
      });
      break;
     }
    }
   }
  }
  return out;
 });
 readonly visibleLiveCharts=computed(()=>{
  const sheetsMap=this.embeddedSheets();
  if(!sheetsMap||!Object.keys(sheetsMap).length)return [];
  const z=this.scale();
  const out:{key:string;pageId:string;pageIndex:number;nodeId:string;assetId:string;sheetId:string;state:unknown;top:number;left:number;x:number;y:number;logicalWidth:number;logicalHeight:number}[]=[];
  const sections=this.session?.engine.getSections()??[];
  for(const slot of this.visiblePages()){
   const doc=slot.page.document;
   for(const cmd of slot.page.commands){
    if(cmd.kind!=='image'||!cmd.nodeId)continue;
    let sheetId=doc?findNodeSheetId(doc,cmd.nodeId):null;
    if(!sheetId){
     for(const sec of sections){
      sheetId=findNodeSheetId(sec.model.state,cmd.nodeId);
      if(sheetId)break;
     }
    }
    if(!sheetId)continue;
    const state=sheetsMap[sheetId];
    if(!savedSheetHasChart(state))continue;
    out.push({
     key:`${slot.page.id}:${cmd.nodeId}`,
     pageId:slot.page.id,
     pageIndex:slot.index,
     nodeId:cmd.nodeId,
     assetId:cmd.assetId,
     sheetId,
     state,
     top:slot.top+cmd.y*z,
     left:slot.left+cmd.x*z,
     x:cmd.x,
     y:cmd.y,
     logicalWidth:Math.max(120,cmd.width),
     logicalHeight:Math.max(80,cmd.height),
    });
   }
  }
  return out;
 });
 readonly selectedImage=signal<CanvasImageHit|null>(null);
 readonly selectedImageMeta=computed(()=>{
  const img=this.selectedImage();
  if(!img||!this.session)return null;
  const props=this.session.getImageProperties(img.nodeId);
  const page=this.session.displayLists[img.pageIndex];
  let sheetId=page?.document?findNodeSheetId(page.document,img.nodeId):null;
  if(!sheetId){
   for(const sec of this.session.engine.getSections()){
    sheetId=findNodeSheetId(sec.model.state,img.nodeId);
    if(sheetId)break;
   }
  }
  const wrap=props?.wrap??'inline';
  const align=props?.align??'left';
  return {
   wrap,
   align,
   sheetId,
   isDrawing:img.assetId.startsWith('weave-drawing://'),
   canFreeDrag:wrap==='infront'||wrap==='behind',
  };
 });
 readonly accessibleBlocks=signal<CanvasAccessibleBlock[]>([]);
 readonly activeA11yBlockId=signal<string|null>(null);
 readonly a11yAnnouncement=signal('');
 readonly totalHeight=signal(0);
 readonly spaceWidth=signal(0);
 readonly proxyTop=signal(0);
 readonly proxyLeft=signal(0);
 dragging=false;composing=false;
 readonly wrapMenuOpen=signal<boolean>(false);
 isResizingImage=false;
 isResizingTable=false;
 readonly tableResizeGuide=signal<{type:'col'|'row';top:number;left:number;width:number;height:number}|null>(null);
 readonly editingRegion=signal<RegionEditState|null>(null);
 protected readonly Math=Math;
 private readonly effectiveGeometry=linkedSignal(()=>this.geometry());
 private readonly effectiveDefaults=linkedSignal(()=>this.defaults());
 private readonly effectiveHeadingNumbering=linkedSignal(()=>this.headingNumbering());
 private readonly effectiveStyleTemplate=linkedSignal(()=>this.styleTemplate());
 readonly stride=computed(()=>this.effectiveGeometry().height*this.scale()+(this.viewMode()==='web'||this.viewMode()==='draft'?4:32));
 private host=inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
 readonly writing=inject(ProofreadingService);
 private readonly i18n=inject(I18nService,{optional:true});
 private cdr=inject(ChangeDetectorRef);
 t(key:string,fallback:string):string {
  return this.i18n?.tf?this.i18n.tf(key,fallback):fallback;
 }
 private viewport?:HTMLElement;private observer?:ResizeObserver;
 private published?:DocumentPage[];private frame:number|null=null;private selectionEmitFrame:number|null=null;private publishTimer:ReturnType<typeof setTimeout>|null=null;private config='';
 private assets=new Map<string,HTMLImageElement>();private disposed=false;
 private lastA11ySelection:DocumentSelection|null|undefined=undefined;
 private lastA11ySection=-1;
 private regionParseCache=new Map<string,{lines:RegionRichLine[];text:string}>();
 private lastClickAt=0;private lastClickX=0;private lastClickY=0;private clickStreak=0;
 private dragCleanup:(() => void)|null=null;
 private readonly scroll=()=>{if(this.frame!==null)return;this.frame=requestAnimationFrame(()=>{this.frame=null;this.refresh();});};
 constructor() {
  effect(()=>{
   const pages=this.pages();
   const geometry=this.effectiveGeometry();
   const defaults=this.effectiveDefaults();
   this.enabled();
   this.headingNumbering();
   this.styleTemplate();
   this.scale();
   this.layoutConfig();
   this.viewMode();
   this.pageMovement();
   const continuous=this.continuous();
   this.embedded();
   this.darkSheet();
   this.trackChangesEnabled();
   this.pageLabel();
   this.ofLabel();
   const modelSections=this.modelSections();
   this.drawings();
   if(!geometry||!pages.length)return;
   untracked(()=>{
    try {
     const config=JSON.stringify([geometry,defaults,continuous]);
     if(!this.session||pages!==this.published){
      const candidate=new CanvasEditSession(geometry,defaults);candidate.engine.continuous=continuous;candidate.load(pages,modelSections);candidate.trackChangesEnabled=this.trackChangesEnabled();candidate.onCheckpoint=()=>this.checkpoint.emit();this.session=candidate;
      this.config=config;queueMicrotask(()=>{if(!this.disposed&&this.session===candidate){this.publish();this.sessionReady.emit();}});
     } else {
      this.session.trackChangesEnabled=this.trackChangesEnabled();
      if(config!==this.config){this.session.engine.continuous=continuous;this.session.engine.reconfigure(geometry,defaults);this.session.geometry=geometry;this.config=config;this.publish();}
     }
     this.refresh();
    } catch { /* Canvas remains primary surface */ }
   });
  });
 }
 ngAfterViewInit():void {
  this.viewport=this.host.closest('[data-document-scroll]') as HTMLElement;
  this.viewport?.addEventListener('scroll',this.scroll,{passive:true});
  if(typeof ResizeObserver!=='undefined'){this.observer=new ResizeObserver(this.scroll);this.observer.observe(this.viewport||this.host);}
  this.scroll();
 }
 publishNow(geometry?:PageGeometry,defaults?:Partial<ResolvedLayoutStyle>,styleTemplate?:StyleTemplate,headingNumbering?:boolean):void {
  if(geometry)this.effectiveGeometry.set(geometry);
  if(defaults)this.effectiveDefaults.set(defaults);
  if(styleTemplate!==undefined)this.effectiveStyleTemplate.set(styleTemplate);
  if(headingNumbering!==undefined)this.effectiveHeadingNumbering.set(headingNumbering);
  if(geometry&&defaults)this.config=JSON.stringify([geometry,defaults]);
  this.publish();this.selectionChange.emit();if(this.session?.selection)this.focus();this.cdr.detectChanges();
 }
 refreshAfterRemote():DocumentPage[]|null {
  if(!this.session||this.disposed)return null;
  if(this.publishTimer){clearTimeout(this.publishTimer);this.publishTimer=null;}
  this.session.renumberHeadings(this.effectiveHeadingNumbering());
  this.session.normalizeApaChapterHeadings(this.effectiveStyleTemplate());
  const nextPages=this.session.pages;
  this.published=nextPages;
  this.refresh();
  this.cdr.markForCheck();
  return nextPages;
 }
 focus():void {
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 private publish():void {if(this.publishTimer){clearTimeout(this.publishTimer);this.publishTimer=null;}if(!this.session)return;this.session.renumberHeadings(this.effectiveHeadingNumbering());this.session.normalizeApaChapterHeadings(this.effectiveStyleTemplate());this.published=this.session.pages;this.changed.emit(this.published);this.refresh();}
 private schedulePublish():void {
  const secPages=this.session?.engine.getSections()[this.session.section]?.displayLists.length??0;
  if(secPages<=3){this.publish();return;}
  if(this.publishTimer)clearTimeout(this.publishTimer);
  this.publishTimer=setTimeout(()=>{this.publishTimer=null;if(!this.disposed&&this.session){this.session.renumberHeadings(this.effectiveHeadingNumbering());this.session.normalizeApaChapterHeadings(this.effectiveStyleTemplate());this.published=this.session.pages;this.changed.emit(this.published);}},80);
 }
 private pageTops:number[]=[];
 private pageLefts:number[]=[];
 private pageHeights:number[]=[];
 private resolvedSectionsCache:ResolvedPageSectionInfo[]=[];
 pageTopFor(index:number):number { return this.pageTops[index] ?? index*this.stride(); }
 pageLeftFor(index:number):number { return this.pageLefts[index] ?? 0; }
 private computePageBoxes(pages:readonly PageDisplayList[]):{tops:number[];lefts:number[];heights:number[];maxWidth:number;totalHeight:number} {
  const scale=this.scale();
  const isSideBySide=this.pageMovement()==='sideBySide'&&!this.embedded()&&this.viewMode()!=='web'&&this.viewMode()!=='draft'&&pages.length>1;
  const gap=this.viewMode()==='web'||this.viewMode()==='draft'?4:32;
  const colGap=24;
  const tops:number[]=[];
  const lefts:number[]=[];
  const heights:number[]=[];
  let y=0;
  let maxWidth=this.effectiveGeometry().width*scale;
  if(isSideBySide){
   maxWidth=0;
   for(let i=0;i<pages.length;i+=2){
    const w0=pages[i].width*scale;
    const w1=i+1<pages.length?pages[i+1].width*scale:0;
    const rowW=w1>0?w0+colGap+w1:w0;
    if(rowW>maxWidth)maxWidth=rowW;
   }
   for(let i=0;i<pages.length;i+=2){
    const w0=pages[i].width*scale;
    const h0=pages[i].height*scale;
    const hasSecond=i+1<pages.length;
    const w1=hasSecond?pages[i+1].width*scale:0;
    const h1=hasSecond?pages[i+1].height*scale:0;
    const rowW=hasSecond?w0+colGap+w1:w0;
    const startX=Math.max(0,(maxWidth-rowW)/2);
    tops.push(y);
    lefts.push(startX);
    heights.push(h0);
    if(hasSecond){
     tops.push(y);
     lefts.push(startX+w0+colGap);
     heights.push(h1);
    }
    y+=Math.max(h0,h1)+gap;
   }
  } else {
   maxWidth=pages.length
    ? Math.max(...pages.map(p=>p.width*scale))
    : this.effectiveGeometry().width*scale;
   for(const page of pages){
    const w=page.width*scale;
    const h=page.height*scale;
    tops.push(y);
    lefts.push(Math.max(0,(maxWidth-w)/2));
    heights.push(h);
    y+=h+gap;
   }
  }
  return {tops,lefts,heights,maxWidth,totalHeight:y+(this.embedded()?0:40)};
 }
 private resolveSectionInfo(pageIndex:number):ResolvedPageSectionInfo|undefined {
  const lc=this.layoutConfig();
  if(!lc)return undefined;
  const srcPages=this.session?.pages??this.pages();
  this.resolvedSectionsCache=resolveDocumentPageSections(srcPages,lc);
  return this.resolvedSectionsCache[pageIndex];
 }
 refresh():void {
  if(!this.session||!this.enabled()){this.visiblePages.set([]);this.accessibleBlocks.set([]);this.activeA11yBlockId.set(null);this.lastA11ySelection=undefined;this.lastA11ySection=-1;return;}
  const t0=this.session.engine.perf.now();
  this.session.renumberHeadings(this.effectiveHeadingNumbering());this.session.normalizeApaChapterHeadings(this.effectiveStyleTemplate());
  const pages=this.session.displayLists;
  const scale=this.scale();
  const boxes=this.computePageBoxes(pages);
  this.pageTops=boxes.tops;
  this.pageLefts=boxes.lefts;
  this.pageHeights=boxes.heights;
  const totalH=boxes.totalHeight;
  this.totalHeight.set(totalH);
  this.spaceWidth.set(boxes.maxWidth);
  const lc=this.layoutConfig();
  this.resolvedSectionsCache=lc?resolveDocumentPageSections(this.session.pages,lc):[];
  let start=0,end=pages.length;
  if(!this.embedded()&&this.viewport&&pages.length>0){
   const vh=this.viewport.clientHeight||900;
   const maxScroll=Math.max(0,totalH-vh);
   const scrollTop=Math.min(this.viewport.scrollTop,maxScroll);
   if(this.viewport.scrollTop>maxScroll)this.viewport.scrollTop=scrollTop;
   const minY=scrollTop-600;
   const maxY=scrollTop+vh+600;
   start=0;
   while(start<pages.length&&(boxes.tops[start]+boxes.heights[start])<minY)start++;
   end=start;
   while(end<pages.length&&boxes.tops[end]<maxY)end++;
   if(start>=end){start=Math.max(0,pages.length-1);end=pages.length;}
  } else if (!this.embedded()) {
   start=0;end=Math.min(pages.length,5);
  }
  const drawingsMap=new Map<string,CanvasSceneData>(Object.entries(this.drawings()));
  const nextVisible=pages.slice(start,end).map((page,offset)=>{
   const assets=new Map<string,CanvasImageSource>();
   const commands=page.commands.filter(command=>{
    if(command.kind!=='image')return true;
    if(command.assetId.startsWith('weave-drawing://'))return true;
    let image=this.assets.get(command.assetId);
    if(!image){image=new Image();image.onload=()=>{if(!this.disposed){this.refresh();this.cdr.markForCheck();}};image.onerror=()=>{};image.src=command.assetId;this.assets.set(command.assetId,image);}
    if(image.complete&&image.naturalWidth){assets.set(command.assetId,image);return true;}return false;
   });
   const pageIndex=start+offset;
   const info=this.resolvedSectionsCache[pageIndex];
   const formatted=info?.formattedPageNumber||String(pageIndex+1);
   const badge=formatted===String(pageIndex+1)?`${pageIndex+1} / ${pages.length}`:`${formatted} · ${pageIndex+1}/${pages.length}`;
   return {index:pageIndex,top:boxes.tops[pageIndex]??0,left:boxes.lefts[pageIndex]??0,badge,page:this.decoratePage({...this.session!.overlay(page),commands,assets,drawings:drawingsMap},pageIndex,pages.length,false,this.resolvedSectionsCache)};
  });
  this.visiblePages.set(nextVisible);
  if(this.remoteCursors().length>0){
   this.layoutVersion.update(v=>v+1);
  }
  const a11yBlocks=this.session.getAccessibleBlocks();
  const blocksChanged=a11yBlocks!==this.accessibleBlocks();
  if(blocksChanged)this.accessibleBlocks.set(a11yBlocks);
  const selection=this.session.selection;
  const sectionIdx=this.session.section;
  if(blocksChanged||selection!==this.lastA11ySelection||sectionIdx!==this.lastA11ySection){
   this.lastA11ySelection=selection;
   this.lastA11ySection=sectionIdx;
   const activeBlockId=this.session.getActiveAccessibleBlockId();
   if(activeBlockId!==this.activeA11yBlockId()){
    this.activeA11yBlockId.set(activeBlockId);
    const matched=activeBlockId?this.findA11yMatch(a11yBlocks,activeBlockId):undefined;
    if(matched)this.a11yAnnouncement.set(`${this.pageLabel()} ${matched.pageIndex+1}: ${matched.text.slice(0,140)}`);
   }
  }
  if(this.editingRegion()){
   this.proxyTop.set(this.regionToolbarTopPx(this.editingRegion()!));
   this.proxyLeft.set(this.pageLeftFor(this.editingRegion()!.pageIndex)+this.effectiveGeometry().left*scale);
  } else if(selection){
   let foundCaret=false;
   for(const slot of nextVisible){
    if(slot.page.caret){this.proxyTop.set(slot.top+slot.page.caret.top*scale);this.proxyLeft.set(slot.left+slot.page.caret.x*scale);foundCaret=true;break;}
    const caret=caretForPosition(pages[slot.index],selection.focus);
    if(caret){this.proxyTop.set(slot.top+caret.top*scale);this.proxyLeft.set(slot.left+caret.x*scale);foundCaret=true;break;}
   }
   if(!foundCaret)for(let i=0;i<pages.length;i++){
    const caret=caretForPosition(pages[i],selection.focus);if(caret){this.proxyTop.set(this.pageTopFor(i)+caret.top*scale);this.proxyLeft.set(this.pageLeftFor(i)+caret.x*scale);break;}
   }
   const currentImg=this.selectedImage();
   if(currentImg&&!this.isResizingImage){
    const p=pages[currentImg.pageIndex];
    const cmd=p?.commands.find(c=>c.kind==='image'&&c.nodeId===currentImg.nodeId);
    if(cmd&&cmd.kind==='image'){this.selectedImage.set({...currentImg,x:cmd.x,y:cmd.y,width:cmd.width,height:cmd.height});}
   }
  }
  this.session.engine.perf.record('render',this.session.engine.perf.now()-t0,undefined,pages.length);
 }
 pointerDown(event:PointerEvent,page:PageDisplayList):void {
  if(event.button!==0||!this.session)return;
  if(this.selectedArtworkId())this.selectArtwork.emit(null);
  if(this.editingRegion())this.commitRegionEdit();
  const rect=(event.currentTarget as HTMLElement).getBoundingClientRect();
  const scale=this.scale();
  const x=(event.clientX-rect.left)/scale,y=(event.clientY-rect.top)/scale;
  const geom=this.effectiveGeometry();
  const lc=this.layoutConfig();
  if(!this.readOnly()&&lc?.showHeaderFooter&&!lc?.apa){
   const pageIndex=this.session.displayLists.findIndex(p=>p.id===page.id);
   const pageH=page.height||geom.height;
   if(pageIndex>=0&&(y<Math.max(20,geom.top-6)||y>pageH-Math.max(20,geom.bottom-6))){
    event.preventDefault();
    this.activePage.emit(pageIndex);
    this.openHeaderFooterEditor(y<geom.top?'header':'footer',pageIndex);
    return;
   }
  }
  if(!event.shiftKey){
   const tableHit=!this.readOnly()?this.session.hitTableBorder(page.id,x,y):null;
   if(tableHit){
    this.startTableResize(event,tableHit,page,x,y);
    return;
   }
   const imageHit=this.session.hitImage(page.id,x,y);
   if(imageHit){
    event.preventDefault();
    const clickCount=this.resolveClickCount(event);
    this.selectedImage.set(imageHit);
    this.wrapMenuOpen.set(false);
    this.proxy()?.nativeElement.focus({preventScroll:true});
    this.activePage.emit(imageHit.pageIndex);
    this.selectionChange.emit();
    if(clickCount>=2&&!this.readOnly()&&imageHit.assetId.startsWith('weave-drawing://')){
     this.editDrawing.emit({drawingId:imageHit.assetId.slice('weave-drawing://'.length),nodeId:imageHit.nodeId});
     return;
    }
    const imgProps=this.session.getImageProperties(imageHit.nodeId);
    if(clickCount<2&&!this.readOnly()&&(imgProps?.wrap==='infront'||imgProps?.wrap==='behind')){
     this.startImageDrag(event,imageHit);
    }
    return;
   }
   const tocHit=this.session.hitTocEntry(page.id,x,y);
   if(tocHit){event.preventDefault();this.tocNavigate.emit(tocHit);return;}
   const latexHit=this.session.hitLatexFormula(page.id,x,y);
   if(latexHit){event.preventDefault();this.latexEdit.emit(latexHit);return;}
  }
  if(!this.readOnly()&&!event.shiftKey){
   const checkboxId=this.session.hitCheckbox(page.id,x,y);
   if(checkboxId){
    event.preventDefault();
    this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
    this.writing.dismiss(this);
    this.activePage.emit(this.session.displayLists.findIndex(p=>p.id===page.id));
    this.edit(()=>this.session!.toggleCheckbox(checkboxId));
    return;
   }
  }
  if(event.ctrlKey||event.metaKey||this.readOnly()){
   const href=this.session.hitLink(page.id,x,y);
   if(href){event.preventDefault();this.linkClick.emit(href);return;}
  }
  this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
  this.writing.dismiss(this);
  const clickCount=!event.shiftKey?this.resolveClickCount(event):1;
  let ok=false;
  if(clickCount>=3)ok=this.session.selectParagraphAt(page.id,x,y);
  else if(clickCount===2)ok=this.session.selectWordAt(page.id,x,y);
  else ok=this.session.selectAt(page.id,x,y,event.shiftKey);
  if(!ok)return;
  event.preventDefault();
  if(clickCount===1){
   this.dragging=true;
   this.attachDragListeners();
  }else{
   this.dragging=false;
  }
  this.activePage.emit(this.session.displayLists.findIndex(p=>p.id===page.id));
  this.refresh();
  this.selectionChange.emit();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 onCanvasContextMenu(event:MouseEvent,page:PageDisplayList):void {
  if(this.readOnly()||!this.session)return;
  const rect=(event.currentTarget as HTMLElement).getBoundingClientRect();
  const scale=this.scale();
  const x=(event.clientX-rect.left)/scale,y=(event.clientY-rect.top)/scale;
  const sel=this.session.selection;
  const hasRangeSelection=Boolean(sel&&(sel.anchor.nodeId!==sel.focus.nodeId||sel.anchor.offset!==sel.focus.offset)&&this.session.getSelectionContext()?.table);
  if(!hasRangeSelection){
   this.session.selectAt(page.id,x,y,false);
  }
  this.refresh();
  const pageIndex=this.session.displayLists.findIndex(p=>p.id===page.id);
  if(pageIndex>=0)this.activePage.emit(pageIndex);
  this.selectionChange.emit();
  if(this.session.getSelectionContext()?.table){
   event.preventDefault();
   this.tableContextMenu.emit({clientX:event.clientX,clientY:event.clientY,pageIndex:Math.max(0,pageIndex)});
  }
 }
 private resolveClickCount(event:PointerEvent):number {
  const now=Date.now();
  const dx=Math.abs(event.clientX-this.lastClickX);
  const dy=Math.abs(event.clientY-this.lastClickY);
  const withinWindow=now-this.lastClickAt<=450&&dx<=6&&dy<=6;
  const count=event.detail>=2?event.detail:(withinWindow?this.clickStreak+1:1);
  this.clickStreak=count;
  this.lastClickAt=now;
  this.lastClickX=event.clientX;
  this.lastClickY=event.clientY;
  return count;
 }
 private attachDragListeners():void {
  this.dragCleanup?.();
  const stop=()=>this.pointerUp();
  window.addEventListener('pointerup',stop,{once:true});
  window.addEventListener('pointercancel',stop,{once:true});
  this.dragCleanup=()=>{
   window.removeEventListener('pointerup',stop);
   window.removeEventListener('pointercancel',stop);
  };
 }
 private emitSelectionChangeThrottled(): void {
  if (this.selectionEmitFrame !== null) return;
  this.selectionEmitFrame = requestAnimationFrame(() => {
   this.selectionEmitFrame = null;
   if (!this.disposed) this.selectionChange.emit();
  });
 }
 pointerUp(): void {
  this.dragging = false;
  this.dragCleanup?.();
  this.dragCleanup = null;
  if (this.selectionEmitFrame !== null) {
   cancelAnimationFrame(this.selectionEmitFrame);
   this.selectionEmitFrame = null;
   if (!this.disposed) this.selectionChange.emit();
  }
 }
 pointerMove(event:PointerEvent,page:PageDisplayList):void {
  if(!this.session||this.isResizingTable||this.isResizingImage)return;
  const target=event.currentTarget as HTMLElement;
  const rect=target.getBoundingClientRect();
  const scale=this.scale();
  const x=(event.clientX-rect.left)/scale,y=(event.clientY-rect.top)/scale;
  if(this.dragging&&!event.buttons){this.pointerUp();}
  if(!this.dragging){
   let cursor = 'text';
   if(
    this.session.hitImage(page.id,x,y)||
    this.session.hitTocEntry(page.id,x,y)||
    this.session.hitLatexFormula(page.id,x,y)||
    (!this.readOnly()&&this.session.hitCheckbox(page.id,x,y))||
    ((event.ctrlKey||event.metaKey||this.readOnly())&&this.session.hitLink(page.id,x,y))
   ){
    cursor = 'pointer';
   }else if(!this.readOnly()){
    const tableHit=this.session.hitTableBorder(page.id,x,y);
    cursor = tableHit?tableHit.type==='col'?'col-resize':'row-resize':'text';
   }
   if (target.style.cursor !== cursor) target.style.cursor = cursor;
   return;
  }
  const prev=this.session.selection;
  if(this.session.selectAt(page.id,x,y,true)){
   const next=this.session.selection;
   if(
    prev&&next&&
    prev.anchor.nodeId===next.anchor.nodeId&&prev.anchor.offset===next.anchor.offset&&
    prev.focus.nodeId===next.focus.nodeId&&prev.focus.offset===next.focus.offset
   )return;
   this.refresh();
   this.emitSelectionChangeThrottled();
  }
 }
 onProxyFocus():void {if(this.writing.notice()?.owner!==this)this.writing.dismiss();}
 beforeInput(event:Event):void {
  const input=event as InputEvent;if(this.readOnly()||this.composing||input.isComposing)return;
  input.preventDefault();
  const activeRegion=this.editingRegion();
  if(activeRegion){
   if(input.inputType==='insertText'||input.inputType==='insertReplacementText'){
    this.editingRegion.set(insertRegionText(activeRegion,input.data||''));
    this.refresh();
   } else if(input.inputType==='insertParagraph'||input.inputType==='insertLineBreak'){
    this.editingRegion.set(splitRegionLine(activeRegion));
    this.refresh();
   } else if(input.inputType==='deleteContentBackward'||input.inputType==='deleteContentForward'){
    this.editingRegion.set(deleteRegion(activeRegion,input.inputType==='deleteContentBackward'));
    this.refresh();
   }
   return;
  }
  const shouldProofread=input.inputType==='insertText'&&Boolean(input.data)&&/\s/.test(input.data!);
  this.edit(()=>{
   let ok=false;
   if(input.inputType==='insertText'||input.inputType==='insertReplacementText')ok=this.session!.insert(input.data||'');
   else if(input.inputType==='insertParagraph'||input.inputType==='insertLineBreak')ok=this.session!.enter();
   else if(input.inputType==='deleteContentBackward'||input.inputType==='deleteContentForward')ok=this.session!.delete(input.inputType==='deleteContentBackward');
   else if(input.inputType==='historyUndo'||input.inputType==='historyRedo'){this.history.emit(input.inputType==='historyRedo');return false;}
   if(!ok)return false;
   if(shouldProofread){
    const result=this.session!.applyProofreading(this.writing.language(),this.writing.enabled());
    if(result){
     const undoFn=result.undo;
     this.writing.notice.set({
      owner:this,
      kind:result.kind,
      before:result.before,
      after:result.after,
      ...(undoFn?{undo:()=>{if(!this.readOnly()&&this.session)this.edit(()=>undoFn());}}:{}),
     });
    }else{
     this.writing.dismiss(this);
    }
   }else{
    this.writing.dismiss(this);
   }
   return true;
  });
 }
 proxyInput():void {const proxy=this.proxy();if(!this.composing&&proxy)proxy.nativeElement.value='';}
 compositionEnd(event:CompositionEvent):void {
  this.composing=false;
  const activeRegion=this.editingRegion();
  if(activeRegion){
   if(event.data&&!this.readOnly()){this.editingRegion.set(insertRegionText(activeRegion,event.data));this.refresh();}
   this.proxyInput();
   return;
  }
  if(event.data&&!this.readOnly())this.edit(()=>this.session!.insert(event.data));
  this.proxyInput();
 }
 keyDown(event:KeyboardEvent):void {
  if(event.isComposing||!this.session)return;
  const activeRegion=this.editingRegion();
  if(activeRegion){
   const meta=event.ctrlKey||event.metaKey,key=event.key.toLowerCase();
   if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();this.commitRegionEdit();return;}
   if(event.key==='Enter'&&event.shiftKey){event.preventDefault();this.editingRegion.set(splitRegionLine(activeRegion));this.refresh();return;}
   if(event.key==='Escape'){event.preventDefault();this.cancelRegionEdit();return;}
   if(meta&&!event.altKey&&key==='b'){event.preventDefault();this.formatRegion('bold');return;}
   if(meta&&!event.altKey&&key==='i'){event.preventDefault();this.formatRegion('italic');return;}
   if(meta&&!event.altKey&&key==='u'){event.preventDefault();this.formatRegion('underline');return;}
   if(meta&&key==='a'){event.preventDefault();this.editingRegion.set(selectAllRegion(activeRegion));this.refresh();return;}
   if(event.key==='ArrowLeft'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'left',event.shiftKey));this.refresh();return;}
   if(event.key==='ArrowRight'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'right',event.shiftKey));this.refresh();return;}
   if(event.key==='ArrowUp'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'up',event.shiftKey));this.refresh();return;}
   if(event.key==='ArrowDown'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'down',event.shiftKey));this.refresh();return;}
   if(event.key==='Home'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'home',event.shiftKey));this.refresh();return;}
   if(event.key==='End'){event.preventDefault();this.editingRegion.set(moveRegionCaret(activeRegion,'end',event.shiftKey));this.refresh();return;}
   return;
  }
  const selectedArtId=this.selectedArtworkId();
  if(selectedArtId&&!this.readOnly()){
   if(event.key==='Backspace'||event.key==='Delete'){
    event.preventDefault();
    this.removeArtwork.emit(selectedArtId);
    return;
   }
   if(event.key==='Escape'){
    event.preventDefault();
    this.selectArtwork.emit(null);
    return;
   }
  }
  const selectedImg=this.selectedImage();
  if(selectedImg){
   if(event.key==='Backspace'||event.key==='Delete'){
    event.preventDefault();
    this.deleteSelectedImage();
    return;
   }
   if(event.key==='Escape'){
    event.preventDefault();
    this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
    return;
   }
  }
  const meta=event.ctrlKey||event.metaKey,key=event.key.toLowerCase();
  if((event.key==='Backspace'||event.key==='Delete')&&!meta&&!event.altKey&&!this.readOnly()){
   event.preventDefault();
   this.edit(()=>this.session!.delete(event.key==='Backspace'));
   return;
  }
  if(event.key==='Tab'&&!meta&&!event.altKey&&!this.readOnly()){
   event.preventDefault();
   const delta:1|-1=event.shiftKey?-1:1;
   this.edit(()=>{
    if(this.session!.isInsideCodeBlock())return this.session!.indentCodeBlock(delta);
    const ctx=this.session!.getSelectionContext();
    if(ctx?.table)return this.session!.navigateTableCell(delta);
    if(ctx?.formats.insertUnorderedList||ctx?.formats.insertOrderedList)return this.session!.indentListItem(delta);
    return this.session!.adjustBlockIndent(delta*24);
   });
   return;
  }
  if(event.key==='Enter'&&(meta||event.shiftKey)&&!event.altKey&&!this.readOnly()&&this.session.isInsideCodeBlock()){
   event.preventDefault();
   this.edit(()=>this.session!.enter(true));
   return;
  }
  if(meta&&!event.altKey&&!event.shiftKey&&(key==='b'||key==='i')){event.preventDefault();if(!this.readOnly()&&!selectedImg)this.edit(()=>this.session!.toggleInlineCommand(key==='b'?'bold':'italic'));return;}
  if(meta&&key==='a'){event.preventDefault();this.session.selectAll();this.refresh();this.selectionChange.emit();return;}
  if(meta&&(key==='z'||key==='y')){event.preventDefault();if(!this.readOnly())this.history.emit(key==='y'||event.shiftKey);return;}
  if(meta&&(key==='home'||key==='end')){event.preventDefault();this.session.moveDocumentBoundary(key==='end',event.shiftKey);this.refresh();this.selectionChange.emit();return;}
  if((event.key==='Home'||event.key==='End')&&!meta&&!event.altKey){event.preventDefault();this.session.moveLineBoundary(event.key==='End',event.shiftKey);this.refresh();this.selectionChange.emit();return;}
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
   event.preventDefault();
   if(event.metaKey)this.session.moveLineBoundary(event.key==='ArrowRight',event.shiftKey);
   else if(event.ctrlKey||event.altKey)this.session.moveWord(event.key==='ArrowLeft'?-1:1,event.shiftKey);
   else this.session.moveHorizontal(event.key==='ArrowLeft'?-1:1,event.shiftKey);
   this.refresh();this.selectionChange.emit();return;
  }
  if(event.key==='ArrowUp'||event.key==='ArrowDown'){
   const selection=this.session.selection;if(!selection)return;event.preventDefault();
   const page=this.session.displayLists.find(p=>caretForPosition(p,selection.focus));if(!page)return;
   const next=this.session.engine.navigateVertically(page.id,selection.focus,event.key==='ArrowUp'?-1:1);
   if(next)this.session.setSelection(this.session.section,{anchor:event.shiftKey?selection.anchor:next.position,focus:next.position});this.refresh();this.selectionChange.emit();return;
  }
 }
 onSelectArtwork(art:DocFloatingArtwork):void {
  this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
  this.selectArtwork.emit(art.id);
  this.activePage.emit(art.pageIndex);
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 editSelectedDrawing():void {
  const img=this.selectedImage();
  if(!img||this.readOnly()||!img.assetId.startsWith('weave-drawing://'))return;
  this.editDrawing.emit({drawingId:img.assetId.slice('weave-drawing://'.length),nodeId:img.nodeId});
 }
 deleteSelectedImage():void {
  const img=this.selectedImage();
  if(!img||!this.session||this.readOnly())return;
  const nodeId=img.nodeId;
  this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
  if(this.session.deleteImage(nodeId)){
   this.publishNow();
   this.selectionChange.emit();
  }
 }
 alignSelectedImage(align:'left'|'center'|'right'):void {
  const img=this.selectedImage();
  if(!img||!this.session||this.readOnly())return;
  if(this.session.alignImage(img.nodeId,align)){
   this.publishNow();
   this.refreshSelectedImageFromModel(img);
   this.selectionChange.emit();
  }
 }
 resizeSelectedImage(width:number,height:number):void {
  const img=this.selectedImage();
  if(!img||!this.session||this.readOnly())return;
  const w=Math.max(24,Math.min(1400,Math.round(width)));
  const h=Math.max(24,Math.min(1400,Math.round(height)));
  if(this.session.resizeImage(img.nodeId,w,h)){
   this.publishNow();
   this.refreshSelectedImageFromModel(img);
   this.selectionChange.emit();
  }
 }
 toggleWrapMenu():void {
  this.wrapMenuOpen.update(v=>!v);
 }
 selectLiveChart(chart:{pageId:string;pageIndex:number;nodeId:string;assetId:string;x:number;y:number;logicalWidth:number;logicalHeight:number}):void {
  if(this.readOnly())return;
  this.selectedImage.set({
   pageId:chart.pageId,
   pageIndex:chart.pageIndex,
   nodeId:chart.nodeId,
   assetId:chart.assetId,
   x:chart.x,
   y:chart.y,
   width:chart.logicalWidth,
   height:chart.logicalHeight,
  });
  this.wrapMenuOpen.set(false);
  this.activePage.emit(chart.pageIndex);
  this.selectionChange.emit();
 }
 clearSelectedImage():void {
  this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
  this.selectionChange.emit();
 }
 moveSelectedImage(x:number,y:number,pageIndex?:number):void {
  const img=this.selectedImage();
  if(!img||!this.session||this.readOnly())return;
  const geom=this.effectiveGeometry();
  const maxPage=Math.max(0,this.session.displayLists.length-1);
  const targetPage=pageIndex!==undefined&&Number.isInteger(pageIndex)?Math.max(0,Math.min(maxPage,pageIndex)):img.pageIndex;
  const clampedX=Math.max(0,Math.min(Math.max(0,geom.width-img.width),Math.round(x)));
  const clampedY=Math.max(0,Math.min(Math.max(0,geom.height-img.height),Math.round(y)));
  if(this.session.moveImagePosition(img.nodeId,clampedX,clampedY,targetPage)){
   this.publishNow();
   this.refreshSelectedImageFromModel({...img,pageIndex:targetPage,pageId:this.session.displayLists[targetPage]?.id??img.pageId,x:clampedX,y:clampedY});
   this.activePage.emit(targetPage);
   const targetCanvas=this.host.querySelector(`[data-canvas-index="${targetPage}"]`) as HTMLElement|null;
   targetCanvas?.scrollIntoView({behavior:'smooth',block:'nearest'});
   this.selectionChange.emit();
  }
 }
 startImageDrag(event:PointerEvent,img:CanvasImageHit):void {
  if(!this.session||this.readOnly()||event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  const startX=event.clientX,startY=event.clientY;
  const initialPageIdx=img.pageIndex;
  const scale=this.scale();
  const docSpace=this.host.querySelector('.canvas-document-space') as HTMLElement|null;
  const docRect=docSpace?.getBoundingClientRect();
  const initialDocX=this.pageLeftFor(initialPageIdx)+img.x*scale;
  const initialDocY=this.pageTopFor(initialPageIdx)+img.y*scale;
  const geom=this.effectiveGeometry();
  const maxX=Math.max(0,geom.width-img.width);
  const maxY=Math.max(0,geom.height-img.height);
  let moved=false;
  this.isResizingImage=true;
  const onMove=(e:PointerEvent)=>{
   if(!moved&&Math.hypot(e.clientX-startX,e.clientY-startY)<3)return;
   moved=true;
   const liveDocRect=docSpace?.getBoundingClientRect()??docRect;
   const nextDocX=initialDocX+(e.clientX-startX);
   const nextDocY=initialDocY+(e.clientY-startY);
   const pointerDocY=liveDocRect?e.clientY-liveDocRect.top:nextDocY;
   let targetSlot=this.visiblePages().find(s=>pointerDocY>=s.top&&pointerDocY<=s.top+s.page.height*scale);
   if(!targetSlot){
    const slots=this.visiblePages();
    let bestDist=Infinity;
    for(const s of slots){
     const center=s.top+(s.page.height*scale)/2;
     const dist=Math.abs(pointerDocY-center);
     if(dist<bestDist){bestDist=dist;targetSlot=s;}
    }
   }
   const targetPageIdx=targetSlot?targetSlot.index:initialPageIdx;
   const targetPageId=targetSlot?targetSlot.page.id:img.pageId;
   const pageLeft=this.pageLeftFor(targetPageIdx);
   const pageTop=this.pageTopFor(targetPageIdx);
   const nextX=Math.max(0,Math.min(maxX,Math.round((nextDocX-pageLeft)/scale)));
   const nextY=Math.max(0,Math.min(maxY,Math.round((nextDocY-pageTop)/scale)));
   this.selectedImage.set({...img,pageIndex:targetPageIdx,pageId:targetPageId,x:nextX,y:nextY});
  };
  const onUp=()=>{
   window.removeEventListener('pointermove',onMove);
   window.removeEventListener('pointerup',onUp);
   window.removeEventListener('pointercancel',onUp);
   this.isResizingImage=false;
   const currentImg=this.selectedImage();
   if(moved&&currentImg&&this.session){
    this.session.moveImagePosition(img.nodeId,currentImg.x,currentImg.y,currentImg.pageIndex);
    this.publishNow();
    this.refreshSelectedImageFromModel(currentImg);
    this.activePage.emit(currentImg.pageIndex);
    this.selectionChange.emit();
   }
  };
  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp,{once:true});
  window.addEventListener('pointercancel',onUp,{once:true});
 }
 setSelectedImageWrap(wrap:'inline'|'square'|'tight'|'behind'|'infront'):void {
  const img=this.selectedImage();
  this.wrapMenuOpen.set(false);
  if(!img||!this.session||this.readOnly())return;
  if(this.session.setImageWrap(img.nodeId,wrap)){
   if(wrap==='infront'||wrap==='behind'){
    this.session.moveImagePosition(img.nodeId,img.x,img.y,img.pageIndex);
   }
   this.publishNow();
   this.refreshSelectedImageFromModel(img);
   this.selectionChange.emit();
  }
 }
 private refreshSelectedImageFromModel(img:CanvasImageHit):void {
  if(!this.session)return;
  const page=this.session.displayLists.find(p=>p.commands.some(c=>c.kind==='image'&&c.nodeId===img.nodeId))??this.session.displayLists[img.pageIndex];
  const cmd=page?.commands.find(c=>c.kind==='image'&&c.nodeId===img.nodeId);
  const pageIndex=page?this.session.displayLists.indexOf(page):img.pageIndex;
  if(cmd&&cmd.kind==='image'&&page){
   this.selectedImage.set({...img,pageId:page.id,pageIndex,x:cmd.x,y:cmd.y,width:cmd.width,height:cmd.height});
  }
 }
 addCaptionToSelectedImage():void {
  const img=this.selectedImage();
  if(!img||!this.session||this.readOnly())return;
  if(this.session.insertImageCaption(img.nodeId)){
   this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
   this.publishNow();
   this.selectionChange.emit();
   this.focus();
  }
 }
 onCanvasDragOver(event:DragEvent):void {
  if(this.readOnly())return;
  if(event.dataTransfer?.types?.includes('Files')){
   event.preventDefault();
   event.dataTransfer.dropEffect='copy';
  }
 }
 onCanvasDrop(event:DragEvent,pageIndex:number):void {
  if(this.readOnly())return;
  const files=Array.from(event.dataTransfer?.files||[]).filter(file=>file.type.startsWith('image/'));
  if(!files.length)return;
  event.preventDefault();
  event.stopPropagation();
  this.activePage.emit(pageIndex);
  for(const file of files){
   this.imageDrop.emit({file,pageIndex});
  }
 }
 startImageResize(event:PointerEvent,img:CanvasImageHit,handle:'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'='se'):void {
  if(!this.session||this.readOnly()||event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  const startX=event.clientX,startY=event.clientY;
  const initialW=img.width,initialH=img.height;
  const ratio=initialW/Math.max(1,initialH);
  const geom=this.effectiveGeometry();
  const scale=this.scale();
  const maxW=geom.width-geom.left-geom.right;
  const maxH=geom.height-geom.top-geom.bottom;
  this.isResizingImage=true;
  const onMove=(e:PointerEvent)=>{
   const dx=(e.clientX-startX)/scale;
   const dy=(e.clientY-startY)/scale;
   let nextW=initialW;
   let nextH=initialH;
   if(handle==='e'||handle==='w'){
    const sign=handle==='w'?-1:1;
    nextW=Math.max(24,Math.min(maxW,Math.round(initialW+sign*dx)));
   } else if(handle==='n'||handle==='s'){
    const sign=handle==='n'?-1:1;
    nextH=Math.max(24,Math.min(maxH,Math.round(initialH+sign*dy)));
   } else {
    const signX=handle.includes('w')?-1:1;
    const signY=handle.includes('n')?-1:1;
    if(e.shiftKey){
     nextW=Math.max(24,Math.min(maxW,Math.round(initialW+signX*dx)));
     nextH=Math.max(24,Math.min(maxH,Math.round(initialH+signY*dy)));
    } else {
     nextW=Math.max(24,Math.min(maxW,Math.round(initialW+signX*dx)));
     nextH=Math.max(24,Math.min(maxH,Math.round(nextW/ratio)));
    }
   }
   this.selectedImage.set({...img,width:nextW,height:nextH});
  };
  const onUp=()=>{
   window.removeEventListener('pointermove',onMove);
   window.removeEventListener('pointerup',onUp);
   window.removeEventListener('pointercancel',onUp);
   this.isResizingImage=false;
   const currentImg=this.selectedImage();
   if(currentImg&&this.session){
    this.session.resizeImage(img.nodeId,currentImg.width,currentImg.height);
    this.publishNow();
    this.refreshSelectedImageFromModel(currentImg);
    this.selectionChange.emit();
   }
  };
  window.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp,{once:true});
  window.addEventListener('pointercancel',onUp,{once:true});
 }
 startTableResize(event:PointerEvent,hit:CanvasTableBorderHit,page:PageDisplayList,clickX?:number,clickY?:number):void {
  if(!this.session||this.readOnly()||event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  this.isResizingTable=true;
  const startX=event.clientX,startY=event.clientY;
  const pageIndex=hit.pageIndex;
  const stride=this.stride();
  const scale=this.scale();
  const geom=this.effectiveGeometry();
  let hasMoved=false;
  const placeCaretFallback=()=>{
   if(!this.session||clickX===undefined||clickY===undefined)return;
   if(this.session.selectAt(page.id,clickX,clickY,false)){
    this.activePage.emit(this.session.displayLists.findIndex(p=>p.id===page.id));
    this.refresh();
    this.selectionChange.emit();
    this.proxy()?.nativeElement.focus({preventScroll:true});
   }
  };

  if(hit.type==='col'&&hit.colIndex!==undefined&&hit.colWidthsPct&&hit.tableWidth){
   const initialWidthsPct=[...hit.colWidthsPct];
   const count=initialWidthsPct.length;
   const colIdx=hit.colIndex;
   const neighbor=colIdx<count-1?colIdx+1:colIdx-1;
   const totalPairPct=initialWidthsPct[colIdx]+(neighbor>=0?initialWidthsPct[neighbor]:0);
   const minColPct=4;
   let finalWidthsPct=initialWidthsPct;

   const onMove=(e:PointerEvent)=>{
    if(!hasMoved&&Math.abs(e.clientX-startX)<2&&Math.abs(e.clientY-startY)<2)return;
    hasMoved=true;
    const dx=(e.clientX-startX)/scale;
    const deltaPct=(dx/hit.tableWidth!)*100;
    if(neighbor>=0){
     let nextW=initialWidthsPct[colIdx]+deltaPct;
     nextW=Math.max(minColPct,Math.min(totalPairPct-minColPct,nextW));
     const nextNeighborW=totalPairPct-nextW;
     finalWidthsPct=[...initialWidthsPct];
     finalWidthsPct[colIdx]=Math.round(nextW*100)/100;
     finalWidthsPct[neighbor]=Math.round(nextNeighborW*100)/100;
    }
    const currentColPctSum=finalWidthsPct.slice(0,colIdx+1).reduce((a,b)=>a+b,0);
    this.tableResizeGuide.set({
     type:'col',
     top:pageIndex*stride,
     left:(hit.tableLeft!+(hit.tableWidth!*(currentColPctSum/100)))*scale,
     width:2,
     height:geom.height*scale,
    });
   };

   const onUp=()=>{
    window.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',onUp);
    this.isResizingTable=false;
    this.tableResizeGuide.set(null);
    if(!hasMoved){placeCaretFallback();return;}
    if(this.session){
     this.session.resizeTableColumn(hit.tableId,colIdx,finalWidthsPct);
     this.publishNow();
     this.selectionChange.emit();
    }
   };
   window.addEventListener('pointermove',onMove);
   window.addEventListener('pointerup',onUp,{once:true});
   window.addEventListener('pointercancel',onUp,{once:true});
  }else if(hit.type==='row'&&hit.rowIndex!==undefined&&hit.rowHeight!==undefined){
   const initialHeight=hit.rowHeight;
   let finalHeight=initialHeight;

   const onMove=(e:PointerEvent)=>{
    if(!hasMoved&&Math.abs(e.clientY-startY)<2&&Math.abs(e.clientX-startX)<2)return;
    hasMoved=true;
    const dy=(e.clientY-startY)/scale;
    finalHeight=Math.max(20,Math.round(initialHeight+dy));
    this.tableResizeGuide.set({
     type:'row',
     top:pageIndex*stride+((hit.rowTop??0)+finalHeight)*scale,
     left:0,
     width:geom.width*scale,
     height:2,
    });
   };

   const onUp=()=>{
    window.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',onUp);
    this.isResizingTable=false;
    this.tableResizeGuide.set(null);
    if(!hasMoved){placeCaretFallback();return;}
    if(this.session){
     this.session.resizeTableRow(hit.tableId,hit.rowIndex!,finalHeight,hit.rowId);
     this.publishNow();
     this.selectionChange.emit();
    }
   };
   window.addEventListener('pointermove',onMove);
   window.addEventListener('pointerup',onUp,{once:true});
   window.addEventListener('pointercancel',onUp,{once:true});
  }
 }
 private edit(action:()=>boolean):void {
  if(!this.session||this.readOnly())return;
  try {if(action()){this.refresh();this.schedulePublish();this.selectionChange.emit();const el=this.proxy()?.nativeElement;el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});}}
  catch { /* Canvas remains primary surface */ }
 }
 copy(event:ClipboardEvent,cut:boolean):void {
  if(!event.clipboardData||!this.session)return;
  const activeRegion=this.editingRegion();
  if(activeRegion){
   event.preventDefault();
   event.clipboardData.setData('text/plain',regionLinesPlainText(activeRegion.lines));
   event.clipboardData.setData('text/html',serializeRegionLinesToHtml(activeRegion.lines));
   if(cut&&!this.readOnly()){
    this.editingRegion.set(deleteRegion(selectAllRegion(activeRegion),true));
    this.refresh();
   }
   return;
  }
  if(this.selectedImage()){
   const image=this.session.imageForClipboard(this.selectedImage()!.nodeId);if(!image)return;
   const element=document.createElement('img');element.src=image.src;element.width=Math.round(image.width);element.height=Math.round(image.height);element.alt=image.alt;
   event.clipboardData.setData('text/html',element.outerHTML);event.clipboardData.setData('text/plain',image.src);event.preventDefault();
   if(cut&&!this.readOnly())this.deleteSelectedImage();return;
  }
  if(!this.session.selection)return;event.preventDefault();
  event.clipboardData.setData('text/plain',this.session.selectedText());
  const selectedHtml=this.session.selectedHtml();
  if(selectedHtml)event.clipboardData.setData('text/html',selectedHtml);
  if(cut&&!this.readOnly())this.edit(()=>this.session!.insert(''));
 }
 async paste(event:ClipboardEvent):Promise<void> {
  if(this.readOnly()||!event.clipboardData||!this.session)return;event.preventDefault();
  const activeRegion=this.editingRegion();
  if(activeRegion){
   const pastedText=event.clipboardData.getData('text/plain');
   if(pastedText){
    this.editingRegion.set(insertRegionText(activeRegion,pastedText));
    this.refresh();
   }
   return;
  }
  const session=this.session,after=this.selectedImage()?.nodeId;
  const insert=(image:{src:string;width:number;height:number;alt?:string})=>{
   if(this.disposed||this.session!==session||this.readOnly())return;
   this.edit(()=>session.pasteImage(image,after));this.selectedImage.set(null);
  };
  const html=event.clipboardData.getData('text/html');
  const text=event.clipboardData.getData('text/plain');
  if(session.isInsideCodeBlock()&&text){
   this.edit(()=>session.pastePlainText(text));
   return;
  }
  const hasMixedBlocks=Boolean(
   html&&
   /<(?:p|div|h[1-6]|ul|ol|blockquote|pre)\b/i.test(html)&&
   (()=>{
    const d=new DOMParser().parseFromString(html,'text/html');
    const clone=d.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('table,script,style,meta,title').forEach(el=>el.remove());
    return (clone.textContent||'').trim().length>0;
   })(),
  );
  const tableHtml=hasMixedBlocks?null:clipboardTableHtml(html,text);
  if(tableHtml){
   const isApa7=Boolean(this.effectiveDefaults()?.apaBorders);
   this.edit(()=>session.pasteTable(tableHtml,isApa7,0,this.effectiveStyleTemplate()?.tableStyle));
   this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
   return;
  }
  const files=Array.from(event.clipboardData.items||[]).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((file):file is File=>!!file);
  if(files.length){
   for(const file of files){
    const src=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);}).catch(()=>null);
    if(!src)continue;
    const image=new Image();image.src=src;
    await image.decode().catch(()=>{});
    insert({src,width:image.naturalWidth||320,height:image.naturalHeight||240,alt:file.name});
   }return;
  }
  if(html){
   const doc=new DOMParser().parseFromString(html,'text/html');const images=Array.from(doc.querySelectorAll('img'));
   if(images.length&&!(doc.body.textContent||'').trim()){
    for(const image of images){
     const src=image.getAttribute('src')||'';
     if(!/^(https?:\/\/|data:image\/(?:png|jpeg|jpg|gif|webp|bmp);|\/(?!\/))/i.test(src))continue;
     insert({src,width:Math.max(1,Math.min(10000,Number(image.getAttribute('width'))||320)),height:Math.max(1,Math.min(10000,Number(image.getAttribute('height'))||240)),alt:image.alt});
    }return;
   }
   if(hasRichClipboardFormatting(html)){
    const richHtml=sanitizeClipboardHtml(html);
    if(richHtml&&this.editAndCheck(()=>session.pasteHtml(richHtml))){
     this.selectedImage.set(null);
  this.wrapMenuOpen.set(false);
     return;
    }
   }
  }
  this.edit(()=>text.includes('\n')?session.pastePlainText(text):session.insert(text));
 }
 private editAndCheck(action:()=>boolean):boolean {
  if(!this.session||this.readOnly())return false;
  try {
   if(action()){this.refresh();this.schedulePublish();this.selectionChange.emit();const el=this.proxy()?.nativeElement;el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});return true;}
   return false;
  } catch { return false; }
 }
 markedPages():DocumentPage[]{if(this.publishTimer){clearTimeout(this.publishTimer);this.publishTimer=null;if(this.session){this.session.renumberHeadings(this.effectiveHeadingNumbering());this.session.normalizeApaChapterHeadings(this.effectiveStyleTemplate());this.published=this.session.pages;this.changed.emit(this.published);}}return this.session?.engine.getMarkedPages()||this.pages();}
 jump(index:number,offsetY=0):void {
  this.refresh();
  const base=this.host.getBoundingClientRect().top-(this.viewport?.getBoundingClientRect().top||0)+(this.viewport?.scrollTop||0);
  const extraY=offsetY>0?Math.max(0,offsetY*this.scale()-48):0;
  this.viewport?.scrollTo({top:base+this.pageTopFor(index)+extraY});
  this.scroll();
  this.selectionChange.emit();
 }
 private findA11yMatch(blocks:readonly CanvasAccessibleBlock[],activeId:string):{pageIndex:number;text:string}|undefined {
  for(const b of blocks){
   if(`canvas-a11y-${b.id}`===activeId)return {pageIndex:b.pageIndex,text:b.text};
   if(b.rows){
    for(const row of b.rows){
     for(const cell of row.cells){
      if(`canvas-a11y-${cell.id}`===activeId)return {pageIndex:b.pageIndex,text:cell.text||b.text};
     }
    }
   }
  }
  return undefined;
 }
 private getParsedRegion(html:string|undefined):{lines:RegionRichLine[];text:string} {
  const key=html||'';
  const cached=this.regionParseCache.get(key);
  if(cached)return cached;
  if(this.regionParseCache.size>16)this.regionParseCache.clear();
  const lines=parseRegionHtmlToLines(key);
  const text=regionLinesPlainText(lines);
  const entry={lines,text};
  this.regionParseCache.set(key,entry);
  return entry;
 }
 private decoratePage(list:PageDisplayList,pageIndex:number,totalPages:number,isExport=false,resolvedSections?:ResolvedPageSectionInfo[]):PageDisplayList {
  const lc=this.layoutConfig();
  const activeRegion=this.editingRegion();
  const isEditingThisPage=activeRegion?.pageIndex===pageIndex;
  const geom=this.effectiveGeometry();
  const secInfo=resolvedSections?.[pageIndex] ?? (lc ? resolveDocumentPageSections(this.session?.pages??this.pages(),lc)[pageIndex] : undefined);
  if(!lc&&!isEditingThisPage){
   if(isExport||!(list.tables?.length))return list;
   return {
    ...list,
    decorations:{
     pageIndex,
     totalPages,
     geometry:{top:geom.top,right:geom.right,bottom:geom.bottom,left:geom.left},
     showTableGridlines:true,
     darkSheet:this.darkSheet(),
    },
   };
  }
  const simplifiedView=this.viewMode()==='web'||this.viewMode()==='draft'||this.embedded();
  const headerHtml=secInfo?.headerHtml??lc?.headerHtml;
  const footerHtml=secInfo?.footerHtml??lc?.footerHtml;
  const headerParsed=simplifiedView?{lines:[],text:''}:this.getParsedRegion(headerHtml);
  const footerParsed=simplifiedView?{lines:[],text:''}:this.getParsedRegion(footerHtml);
  return {
   ...list,
   backgroundColor:lc?.pageColor||list.backgroundColor,
   decorations:{
    border:simplifiedView?undefined:lc?.pageBorder,
    watermarkText:simplifiedView?undefined:lc?.watermarkText,
    showLineNumbers:simplifiedView?false:lc?.showLineNumbers,
    pageIndex,
    totalPages,
    geometry:{top:geom.top,right:geom.right,bottom:geom.bottom,left:geom.left},
    apa:simplifiedView?undefined:lc?.apa,
    showHeaderFooter:simplifiedView?false:Boolean(lc?.showHeaderFooter||isEditingThisPage),
    suppressHeaderFooter:simplifiedView?false:Boolean(secInfo?.suppressHeaderFooter),
    formattedPageNumber:secInfo?.formattedPageNumber||String(pageIndex+1),
    formattedTotalPages:secInfo?.formattedTotalPages||String(totalPages),
    headerText:headerParsed.text,
    footerText:footerParsed.text,
    headerLines:headerParsed.lines,
    footerLines:footerParsed.lines,
    ...(isEditingThisPage&&activeRegion?{
     activeRegionEdit:{
      zone:activeRegion.zone,
      lines:activeRegion.lines,
      cursor:activeRegion.cursor,
      selectionAnchor:activeRegion.anchor,
     },
    }:{}),
    pageLabel:this.pageLabel(),
    ofLabel:this.ofLabel(),
    darkSheet:this.darkSheet(),
    showTableGridlines:!isExport,
   },
  };
 }
 perfReport():CanvasPerfReport|null {
  return this.session?this.session.engine.perf.getReport():null;
 }
 exportDisplayLists(options?:{hideComments?:boolean}):PageDisplayList[] {
  if (!this.session) return [];
  this.session.syncTocPageNumbers?.();
  const lc=this.layoutConfig();
  const hideComments=options?.hideComments ?? this.hideComments();
  if (hideComments) {
   const snaps=this.session.engine.snapshot();
   const cleanSnaps=snaps.map(s=>({
    ...s,
    state:{...s.state,roots:stripCommentMarkersFromNodes(s.state.roots)},
   }));
   const cleanEngine=new DocumentCanvasEngine(undefined,this.effectiveDefaults());
   cleanEngine.restore(cleanSnaps,this.effectiveGeometry());
   const cleanSections=cleanEngine.getSections();
   const cleanLists=cleanSections.flatMap(s=>s.displayLists);
   const cleanPages=cleanEngine.getPages();
   const resolved=lc?resolveDocumentPageSections(cleanPages,lc):undefined;
   const decorated=cleanLists.map((list,idx)=>this.decoratePage(list,idx,cleanLists.length,true,resolved));
   return attachCanvasPdfNavigation(decorated,cleanSections);
  }
  const lists=this.session.displayLists||[];
  const resolved=lc?resolveDocumentPageSections(this.session.pages,lc):undefined;
  const decorated=lists.map((list,idx)=>this.decoratePage(list,idx,lists.length,true,resolved));
  return attachCanvasPdfNavigation(decorated,this.session.engine.getSections());
 }
 openHeaderFooterEditor(zone:'header'|'footer',pageIndex=0):void {
  if(this.readOnly())return;
  const lc=this.layoutConfig();
  const clamped=Math.max(0,Math.min(pageIndex,Math.max(0,(this.session?.displayLists.length||1)-1)));
  const info=this.resolveSectionInfo(clamped);
  const raw=zone==='header'?(info?.headerHtml??lc?.headerHtml):(info?.footerHtml??lc?.footerHtml);
  this.editingRegion.set(createRegionEditState(zone,clamped,raw,'#334155'));
  this.refresh();
  queueMicrotask(()=>{this.proxy()?.nativeElement.focus({preventScroll:true});});
 }
 regionToolbarTopPx(region:{zone:'header'|'footer';pageIndex:number}):number {
  const geom=this.effectiveGeometry();
  const scale=this.scale();
  const base=this.pageTopFor(region.pageIndex);
  const pageH=(this.session?.displayLists[region.pageIndex]?.height)||geom.height;
  return region.zone==='header'
   ? base+Math.max(4,(geom.top-56)*scale)
   : base+Math.max(12,(pageH-Math.max(58,geom.bottom+22))*scale);
 }
 isRegionFirstPageDifferent(pageIndex:number):boolean {
  const info=this.resolveSectionInfo(pageIndex);
  return info?.differentFirstPage ?? Boolean(this.layoutConfig()?.differentFirstPage);
 }
 insertRegionField(field:'page'|'totalPages'):void {
  const region=this.editingRegion();
  if(!region)return;
  const token=field==='page'?'{{page}}':'{{totalPages}}';
  this.editingRegion.set(insertRegionText(region,token));
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 toggleRegionDifferentFirstPage(pageIndex:number):void {
  const next=!this.isRegionFirstPageDifferent(pageIndex);
  this.headerFooterChange.emit({differentFirstPage:next,pageIndex});
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 formatRegion(command:'bold'|'italic'|'underline'|'justifyLeft'|'justifyCenter'|'justifyRight'):void {
  const region=this.editingRegion();
  if(!region)return;
  if(command==='bold'||command==='italic'||command==='underline'){
   this.editingRegion.set(toggleRegionStyle(region,command));
  } else {
   const align=command==='justifyCenter'?'center':command==='justifyRight'?'right':'left';
   this.editingRegion.set(setRegionAlignment(region,align));
  }
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 applyRegionColor(color:string):void {
  const region=this.editingRegion();
  if(!region)return;
  this.editingRegion.set(applyRegionRunColor(region,color));
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 commitRegionEdit():void {
  const region=this.editingRegion();
  if(!region)return;
  const html=serializeRegionLinesToHtml(region.lines);
  this.editingRegion.set(null);
  this.headerFooterChange.emit({...((region.zone==='header')?{headerHtml:html}:{footerHtml:html}),pageIndex:region.pageIndex});
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 cancelRegionEdit():void {
  this.editingRegion.set(null);
  this.refresh();
  this.proxy()?.nativeElement.focus({preventScroll:true});
 }
 ngOnDestroy():void {
  this.disposed=true;this.dragCleanup?.();this.dragCleanup=null;this.writing.dismiss(this);if(this.publishTimer){clearTimeout(this.publishTimer);this.publishTimer=null;}this.viewport?.removeEventListener('scroll',this.scroll);this.observer?.disconnect();if(this.frame!==null)cancelAnimationFrame(this.frame);if(this.selectionEmitFrame!==null)cancelAnimationFrame(this.selectionEmitFrame);
  for(const image of this.assets.values()){image.onload=null;image.onerror=null;}this.assets.clear();this.visiblePages.set([]);
 }
}
