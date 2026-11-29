import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, AudioLines, AudioWaveform, BookmarkPlus, ChevronLeft,
  ChevronRight, Clock3, Disc3, ExternalLink, FastForward, FileImage, FileVideo, FolderOpen, Github,
  FolderSearch, Heart, Home, Image as ImageIcon, Info, Keyboard, Library,
  ListMusic, ListPlus, Maximize, Minimize, MoreHorizontal, Music2, PanelLeft,
  Pause, Pin, Play, Plus, PictureInPicture2, Ratio, RectangleHorizontal, Rewind, RotateCw,
  Search, Settings2, Shuffle, Repeat2, SkipBack, SkipForward, SlidersHorizontal,
  Subtitles, Trash2, Volume2, VolumeX, X, Sparkles
} from "lucide-react";
import LyricsSyncStudio from "./features/lyrics/LyricsSyncStudio";
import MediaStudio from "./features/studio/MediaStudio";
import CommandPalette, { type PaletteCommand } from "./features/studio/CommandPalette";
import { normalizeLyricsKey, parseLrc } from "./features/lyrics/lyricsEngine.mjs";


type Kind = "audio" | "video" | "image";
type MediaFile = { name:string; url:string; path?:string };
type MediaInfo = {title:string|null;artist:string|null;album:string|null;year:number|null;artwork:string|null;duration:number|null;bitrate:number|null;genre?:string[];trackNo?:number|null;discNo?:number|null;replayGainTrackDb?:number|null;replayGainAlbumDb?:number|null};
type Item = {id:string;name:string;url:string;path?:string;kind:Kind;thumbnail?:string;thumbnailAttempted?:boolean;artworkAttempted?:boolean;info?:MediaInfo|null;metadataLoaded?:boolean};
type View = "player" | "library" | "recent" | "favorites";
type Drawer = "queue" | "playlists" | null;
type Subtitle = {name:string;content:string;path?:string};
type LyricsPayload = {status:string;trackName?:string;artistName?:string;albumName?:string;duration?:number|null;plainLyrics?:string|null;syncedLyrics?:string|null;savedPath?:string;source?:string;message?:string;retryAfter?:number|null};

const lyricsIdentityFor=(item:Item)=>{
 let cleaned=item.name.replace(/\.[^.]+$/,"").replace(/_/g," ").trim();
 // Strip common YouTube/video labels and technical quality/codec suffixes.
 for(let index=0;index<5;index++){
  const next=cleaned
   .replace(/\s*[\[(](?:\d{3,4}\s*p|4k|8k|uhd|fhd|hd\b|official\b|live\s+video\b|music\s+video\b|lyrics?\b|visualizer\b|audio\b|performance\b|session\b)[^\]\)]*[\])]\s*$/i,"")
   .trim();
  if(next===cleaned)break;
  cleaned=next;
 }
 cleaned=cleaned
  .replace(/\s+\b(?:\d{3,4}p|4k|8k|uhd|fhd|2160p|1440p|1080p|720p)\b.*$/i,"")
  .replace(/\s*[-–—]?\s*(?:official\s+)?(?:live\s+)?(?:music\s+)?(?:video|visualizer|lyrics|audio)\s*$/i,"")
  .replace(/\s+/g," ").trim();
 const split=cleaned.match(/^(.{1,80}?)\s+[-–—]\s+(.{1,180})$/);
 const guessedArtist=split?.[1]?.trim()??"";
 const guessedTitle=split?.[2]?.trim()??cleaned;
 return {
  title:(item.info?.title?.trim()||guessedTitle||cleaned).slice(0,240),
  artist:(item.info?.artist?.trim()||guessedArtist).slice(0,240),
  album:(item.info?.album?.trim()||"").slice(0,240)
 };
};
type Playlist = {id:string;name:string;paths:string[]};
const audio=/\.(mp3|wav|flac|aac|ogg|m4a|wma|aiff|opus)$/i;
const video=/\.(mp4|mkv|avi|mov|webm|m4v|mpg|mpeg|wmv|ts)$/i;
const image=/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const EQ_FREQS=[32,64,125,250,500,1000,2000,4000,8000,16000];
const EQ_LABELS=["32","64","125","250","500","1k","2k","4k","8k","16k"];
const stamp=(value:number)=>{if(!Number.isFinite(value)||value<0)return "0:00";const total=Math.floor(value),hours=Math.floor(total/3600),minutes=Math.floor(total%3600/60),seconds=total%60;return (hours?hours+":"+String(minutes).padStart(2,"0"):minutes)+":"+String(seconds).padStart(2,"0");};
const mediaKind=(name:string):Kind|null=>audio.test(name)?"audio":video.test(name)?"video":image.test(name)?"image":null;
const createItem=(file:File|MediaFile):Item|null=>{const kind=mediaKind(file.name);if(!kind)return null;const hasUrl="url" in file;const pathValue=("path" in file&&typeof file.path==="string")?file.path:undefined;return{id:crypto.randomUUID(),name:file.name,kind,url:hasUrl?file.url:URL.createObjectURL(file as File),path:pathValue};};
const toVtt=(source:string,delay=0)=>{let text=source.replace(/^\uFEFF/,"").replace(/\r/g,"").replace(/^(\d+)\s*\n/gm,"");if(!/^WEBVTT/m.test(text))text="WEBVTT\n\n"+text;const parse=(s:string)=>{const m=s.match(/^(\d{2}):(\d{2}):(\d{2})[.,](\d{3})$/);return m?((+m[1]*3600)+(+m[2]*60)+(+m[3]))*1000+(+m[4]):null;};const format=(n:number)=>{n=Math.max(0,n);const h=Math.floor(n/3600000),m=Math.floor(n%3600000/60000),s=Math.floor(n%60000/1000),ms=n%1000;return String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0")+"."+String(ms).padStart(3,"0");};return text.replace(/(\d{2}:\d{2}:\d{2}[.,]\d{3})\s+-->\s+(\d{2}:\d{2}:\d{2}[.,]\d{3})/g,(all,a,b)=>{const start=parse(a.replace(",", ".")),end=parse(b.replace(",", "."));return start===null||end===null?all:format(start+delay)+" --> "+format(end+delay);});};
const readStore=<T,>(key:string,fallback:T):T=>{try{const value=localStorage.getItem(key);return value?JSON.parse(value) as T:fallback;}catch{return fallback;}};
const createVideoThumbnail=(src:string):Promise<string|null>=>new Promise(resolve=>{
 const video=document.createElement("video");video.muted=true;video.preload="metadata";video.playsInline=true;
 let finished=false;let timeout=0;
 const finish=(value:string|null)=>{if(finished)return;finished=true;window.clearTimeout(timeout);video.pause();video.removeAttribute("src");video.load();resolve(value);};
 const capture=()=>{if(finished||video.readyState<2||!video.videoWidth||!video.videoHeight)return;try{const width=360,height=Math.max(1,Math.round(width*video.videoHeight/video.videoWidth));const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;const context=canvas.getContext("2d");if(!context)return finish(null);context.drawImage(video,0,0,width,height);finish(canvas.toDataURL("image/jpeg",.68));}catch{finish(null);}};
 const onMetadata=()=>{const target=Number.isFinite(video.duration)&&video.duration>2?Math.min(2,video.duration*.08):0;if(target>0){try{video.currentTime=target;}catch{capture();}}else capture();};
 video.addEventListener("loadedmetadata",onMetadata,{once:true});video.addEventListener("loadeddata",()=>{if(video.currentTime<.05)capture();},{once:true});video.addEventListener("seeked",capture,{once:true});video.addEventListener("error",()=>finish(null),{once:true});
 timeout=window.setTimeout(()=>{capture();if(!finished)finish(null);},5500);video.src=src;video.load();
});


export default function App(){
 const media=useRef<HTMLMediaElement|null>(null),picker=useRef<HTMLInputElement>(null),folderInput=useRef<HTMLInputElement|null>(null),subs=useRef<HTMLInputElement>(null),hideTimer=useRef<number|undefined>(undefined),audioContext=useRef<AudioContext|null>(null),analyser=useRef<AnalyserNode|null>(null),outputGain=useRef<GainNode|null>(null),filters=useRef<BiquadFilterNode[]>([]);
 const savedPlayback=readStore<{volume?:number;muted?:boolean;rate?:number;repeat?:boolean;shuffle?:boolean;eqEnabled?:boolean;eqGains?:number[]}>("merci:playback-settings",{});
 const [items,setItems]=useState<Item[]>([]),[activeId,setActiveId]=useState<string|null>(null),[playing,setPlaying]=useState(false),[view,setView]=useState<View>("player"),[menuOpen,setMenuOpen]=useState<string|null>(null),[query,setQuery]=useState(""),[libraryFilter,setLibraryFilter]=useState<Kind|"all">("all"),[sortBy,setSortBy]=useState<"added"|"name"|"recent">("added"),[position,setPosition]=useState(0),[duration,setDuration]=useState(0),[buffered,setBuffered]=useState(0),[seekPreview,setSeekPreview]=useState<{time:number;percent:number}|null>(null),[loopA,setLoopA]=useState<number|null>(null),[loopB,setLoopB]=useState<number|null>(null),[volume,setVolume]=useState(()=>Math.max(0,Math.min(1,savedPlayback.volume??.8))),[muted,setMuted]=useState(()=>savedPlayback.muted??false),[rate,setRate]=useState(()=>[.5,.75,1,1.25,1.5,1.75,2].includes(savedPlayback.rate??1)?savedPlayback.rate??1:1),[repeat,setRepeat]=useState(()=>savedPlayback.repeat??false),[shuffle,setShuffle]=useState(()=>savedPlayback.shuffle??false),[favorites,setFavorites]=useState<string[]>(()=>readStore("merci:favorites",[])),[recentPaths,setRecentPaths]=useState<string[]>(()=>readStore("merci:recent",[])),[playlists,setPlaylists]=useState<Playlist[]>(()=>readStore("merci:playlists",[])),[bookmarks,setBookmarks]=useState<Record<string,number[]>>(()=>readStore("merci:bookmarks",{})),[videoBrightness,setVideoBrightness]=useState(100),[videoContrast,setVideoContrast]=useState(100),[videoSaturation,setVideoSaturation]=useState(100),[videoRotation,setVideoRotation]=useState(0),[pipActive,setPipActive]=useState(false),[alwaysOnTop,setAlwaysOnTopState]=useState(false),[infoOpen,setInfoOpen]=useState(false),[lyricsData,setLyricsData]=useState<LyricsPayload|null>(null),[lyricsLoading,setLyricsLoading]=useState(false),[lyricsOpen,setLyricsOpen]=useState(false),[lyricsEditorOpen,setLyricsEditorOpen]=useState(false),[lyricsRetry,setLyricsRetry]=useState(0),[lyricsMode,setLyricsMode]=useState<"synced"|"plain">("synced"),[lyricsFontSize,setLyricsFontSize]=useState(48),[lyricsBackdropBrightness,setLyricsBackdropBrightness]=useState(50),[lyricsAlign,setLyricsAlign]=useState<"center"|"left">("center"),[lyricsOffsets,setLyricsOffsets]=useState<Record<string,number>>(()=>readStore("merci:lyrics-offsets",{})),[sleepMinutes,setSleepMinutes]=useState(0),[audioOutputs,setAudioOutputs]=useState<MediaDeviceInfo[]>([]),[outputDevice,setOutputDevice]=useState("default");
 const [subtitle,setSubtitle]=useState<Subtitle|null>(null),[subtitleDelay,setSubtitleDelay]=useState(0),[subtitleSize,setSubtitleSize]=useState(26),[subtitleColor,setSubtitleColor]=useState("#ffffff"),[subtitleFont,setSubtitleFont]=useState("Arial"),[subtitleBg,setSubtitleBg]=useState(.55),[subtitleUrl,setSubtitleUrl]=useState<string|null>(null),[captions,setCaptions]=useState(true),[aspect,setAspect]=useState("Default");
 const [replayGainEnabled,setReplayGainEnabled]=useState(()=>readStore("merci:replaygain-enabled",true));
 const [error,setError]=useState(""),[sidebar,setSidebar]=useState(true),[theme,setTheme]=useState<"dark"|"light">(()=>readStore("merci:theme","dark")),[settings,setSettings]=useState(false),[settingsTab,setSettingsTab]=useState<"playback"|"about">("playback"),[shortcutsOpen,setShortcutsOpen]=useState(false),[dragging,setDragging]=useState(false),[eqOpen,setEqOpen]=useState(false),[eqEnabled,setEqEnabled]=useState(()=>savedPlayback.eqEnabled??true),[eqGains,setEqGains]=useState<number[]>(()=>Array.from({length:10},(_,index)=>{const value=savedPlayback.eqGains?.[index]??0;return Number.isFinite(value)?Math.max(-12,Math.min(12,value)):0;})),[spectrum,setSpectrum]=useState<number[]>(Array(24).fill(3)),[drawer,setDrawer]=useState<Drawer>(null),[playlistComposerOpen,setPlaylistComposerOpen]=useState(false),[playlistNameDraft,setPlaylistNameDraft]=useState(""),[playlistDraftPaths,setPlaylistDraftPaths]=useState<string[]>([]),[playlistSelectedIds,setPlaylistSelectedIds]=useState<string[]>([]),[pendingPlaylistItemId,setPendingPlaylistItemId]=useState<string|null>(null),[scanBusy,setScanBusy]=useState(false),[scanProgress,setScanProgress]=useState(""),[fullscreen,setFullscreen]=useState(false),[controlsVisible,setControlsVisible]=useState(true),[widePlayer,setWidePlayer]=useState(false);
 const [studioOpen,setStudioOpen]=useState(false),[commandOpen,setCommandOpen]=useState(false);
 const [density,setDensity]=useState<"comfortable"|"compact">(()=>readStore("merci:density","comfortable"));
 const [videoPreviewThumb,setVideoPreviewThumb]=useState<string|null>(null);
 const previewVideoRef=useRef<HTMLVideoElement|null>(null),previewTimeRef=useRef<number|null>(null),previewTimerRef=useRef<number|undefined>(undefined);
 const [visualizer,setVisualizer]=useState<"bars"|"wave"|"mirror">(()=>readStore("merci:visualizer","bars"));
 const playedStatKey=useRef("");
 const attachMedia=useCallback((element:HTMLMediaElement|null)=>{media.current=element;},[]);
 const lyricsRequestKey=useRef("");
 const thumbnailJobs=useRef<Set<string>>(new Set());
 const metadataJobs=useRef<Set<string>>(new Set());const metadataActive=useRef<Set<string>>(new Set());const thumbnailActive=useRef<Set<string>>(new Set());const artworkJobs=useRef<Set<string>>(new Set());const artworkActive=useRef<Set<string>>(new Set());
 const activeLyricRef=useRef<HTMLDivElement|null>(null);
 const active=items.find(item=>item.id===activeId)??null;
 const subtitleProfileKey=active?.kind==="video"?(active.path??active.id):null;
 const subtitleProfileReady=useRef<string|null>(null);
 useEffect(()=>{
  subtitleProfileReady.current=subtitleProfileKey;
  if(!subtitleProfileKey)return;
  const profiles=readStore<Record<string,{delay?:number;size?:number;color?:string;font?:string;background?:number;captions?:boolean}>>("merci:subtitle-profiles",{});
  const saved=profiles[subtitleProfileKey];
  setSubtitleDelay(saved?.delay??0);setSubtitleSize(saved?.size??26);setSubtitleColor(saved?.color??"#ffffff");setSubtitleFont(saved?.font??"Arial");setSubtitleBg(saved?.background??.55);setCaptions(saved?.captions??true);
 },[activeId,subtitleProfileKey]);
 useEffect(()=>{
  if(!subtitleProfileKey||subtitleProfileReady.current!==subtitleProfileKey)return;
  const profiles=readStore<Record<string,unknown>>("merci:subtitle-profiles",{});
  profiles[subtitleProfileKey]={delay:subtitleDelay,size:subtitleSize,color:subtitleColor,font:subtitleFont,background:subtitleBg,captions};
  try{localStorage.setItem("merci:subtitle-profiles",JSON.stringify(profiles));}catch{}
 },[subtitleProfileKey,subtitleDelay,subtitleSize,subtitleColor,subtitleFont,subtitleBg,captions]);
 const lyricsIdentity=active&&active.kind!=="image"?lyricsIdentityFor(active):null;
 const filtered=useMemo(()=>{const source=view==="recent"?items.filter(item=>item.path&&recentPaths.includes(item.path)):view==="favorites"?items.filter(item=>favorites.includes(item.path??item.id)):items;const matches=source.filter(item=>(libraryFilter==="all"||item.kind===libraryFilter)&&item.name.toLowerCase().includes(query.toLowerCase()));if(sortBy==="name")return [...matches].sort((a,b)=>(a.info?.title||a.name.replace(/\.[^.]+$/,"")).localeCompare(b.info?.title||b.name.replace(/\.[^.]+$/,"")));if(sortBy==="recent")return [...matches].sort((a,b)=>(a.path?recentPaths.indexOf(a.path):Number.MAX_SAFE_INTEGER)-(b.path?recentPaths.indexOf(b.path):Number.MAX_SAFE_INTEGER));return matches;},[items,view,recentPaths,favorites,query,libraryFilter,sortBy]);
 const remember=(paths:string[])=>{const next=[...new Set([...paths,...recentPaths])].slice(0,40);setRecentPaths(next);try{localStorage.setItem("merci:recent",JSON.stringify(next));}catch{}};
 const select=useCallback((id:string)=>{const selected=items.find(item=>item.id===id);if(!selected)return;setActiveId(id);setPosition(0);setDuration(0);setPlaying(selected.kind!=="image");setSubtitle(null);setSubtitleDelay(0);setLoopA(null);setLoopB(null);setBuffered(0);setSeekPreview(null);setPipActive(false);setView("player");setDrawer(null);setError("");if(selected.path)remember([selected.path]);},[items,recentPaths]);
 const addFiles=useCallback((files:(File|MediaFile)[])=>{const valid=files.map(createItem).filter((item):item is Item=>!!item);if(!valid.length){setError("No supported audio, video or image files were found.");return;}setError("");const seen=new Set(items.map(item=>item.path).filter((value):value is string=>!!value));const added:Item[]=[];for(const item of valid){if(!item.path||!seen.has(item.path)){added.push(item);if(item.path)seen.add(item.path);}}setItems(old=>[...old,...added]);const first=added[0]??items.find(item=>item.path===valid[0].path)??valid[0];setActiveId(first.id);setPosition(0);setDuration(0);setBuffered(0);setSeekPreview(null);setLoopA(null);setLoopB(null);setPipActive(false);setPlaying(first.kind!=="image");setView("player");setDrawer(null);if(first.path)remember([first.path]);},[items,recentPaths]);
 const openFiles=useCallback(async()=>{try{if(window.merci){const files=await window.merci.openFiles();if(files.length)addFiles(files);}else picker.current?.click();}catch{setError("Unable to open the selected media files.");}},[addFiles]);
 const scanFolder=useCallback(async()=>{try{setScanBusy(true);setScanProgress("Opening media folder…");if(window.merci){const files=await window.merci.openFolder();if(files.length){addFiles(files);setScanProgress("Added "+files.length.toLocaleString()+" media files from the folder");}else setScanProgress("No supported media files found.");}else folderInput.current?.click();}catch{setError("Unable to open this folder. Check folder permissions and try again.");}finally{setScanBusy(false);}},[addFiles]);
 const step=useCallback((direction:number)=>{
  if(!items.length)return;
  const index=items.findIndex(item=>item.id===activeId);
  let next=direction>0?(index+1)%items.length:(index-1+items.length)%items.length;
  if(shuffle&&items.length>1){
   const history=readStore<string[]>("merci:shuffle-history",[]);
   const candidates=items.map((item,i)=>({item,i})).filter(value=>value.i!==index&&(!value.item.path||!history.includes(value.item.path)));
   const pool=candidates.length?candidates:items.map((item,i)=>({item,i})).filter(value=>value.i!==index);
   const chosen=pool[Math.floor(Math.random()*pool.length)];
   next=chosen?.i??next;
   const chosenPath=items[next]?.path;
   if(chosenPath){const updated=[chosenPath,...history.filter(path=>path!==chosenPath)].slice(0,Math.max(2,Math.min(12,items.length-1)));try{localStorage.setItem("merci:shuffle-history",JSON.stringify(updated));}catch{}}
  }
  select(items[next].id);
 },[items,activeId,shuffle,select]);
 const toggle=useCallback(()=>{if(!active){void openFiles();return;}if(active.kind!=="image")setPlaying(value=>!value);},[active,openFiles]);
 const stop=()=>{setPlaying(false);if(media.current)media.current.currentTime=0;setPosition(0);};
 const openSubtitle=async(file?:File)=>{if(!file)return;const content=await file.text();if(!/\.(srt|vtt)$/i.test(file.name)){setError("Choose an SRT or VTT subtitle file.");return;}setSubtitle({name:file.name,content});setCaptions(true);};
 const persistPlaylists=(next:Playlist[])=>{setPlaylists(next);try{localStorage.setItem("merci:playlists",JSON.stringify(next));}catch{setError("Playlist changes could not be saved in this browser profile.");}};
 const createPlaylist=(paths:string[] = [])=>{
  const seed=[...new Set((paths.length?paths:(active?.path?[active.path]:[])).filter(Boolean))];
  const preselected=items.filter(item=>item.path&&seed.includes(item.path));
  const known=new Set(preselected.map(item=>item.path!));
  setPlaylistDraftPaths(seed.filter(path=>!known.has(path)));
  setPlaylistSelectedIds(preselected.map(item=>item.id));
  setPlaylistNameDraft("");
  setPlaylistComposerOpen(true);
 };
 const confirmCreatePlaylist=()=>{
  const name=playlistNameDraft.trim();if(!name){setError("Enter a name for your playlist.");return;}
  const chosen=items.filter(item=>playlistSelectedIds.includes(item.id)&&item.path).map(item=>item.path!);
  const paths=[...new Set([...playlistDraftPaths,...chosen])];
  const next=[...playlists,{id:crypto.randomUUID(),name,paths}];
  persistPlaylists(next);setPlaylistComposerOpen(false);setPendingPlaylistItemId(null);setDrawer("playlists");setScanProgress("Playlist created.");
 };
 const addItemToPlaylist=(item:Item,id:string)=>{
  if(!item.path){setError("Open this media from a file or folder to add it to a playlist.");return;}
  const next=playlists.map(list=>list.id===id?{...list,paths:[...new Set([...list.paths,item.path!])]}:list);
  persistPlaylists(next);
  setPendingPlaylistItemId(null);
  setScanProgress("Added to playlist.");
 };
 const playStudioPaths=async(paths:string[])=>{
  const unique=[...new Set(paths.filter(Boolean))];
  if(!unique.length)return;
  const byPath=new Map(items.filter(item=>item.path).map(item=>[item.path!,item]));
  if(window.merci){
   const missing=unique.filter(path=>!byPath.has(path));
   if(missing.length){
    const restored=await window.merci.restoreFiles(missing);
    restored.map(createItem).filter((item):item is Item=>!!item).forEach(item=>{if(item.path)byPath.set(item.path,item);});
   }
  }
  const ordered=unique.map(path=>byPath.get(path)).filter((item):item is Item=>!!item);
  if(!ordered.length){setError("No available files matched this collection.");return;}
  setItems(ordered);
  const first=ordered[0];setActiveId(first.id);setPosition(0);setDuration(0);setBuffered(0);setPlaying(first.kind!=="image");setView("player");setDrawer(null);setStudioOpen(false);
 };
 const playPlaylist=async(list:Playlist)=>{if(!list.paths.length){setError("This playlist is empty. Add some media before playing it.");return;}const byPath=new Map(items.filter(item=>item.path).map(item=>[item.path!,item]));if(window.merci){const missing=list.paths.filter(path=>!byPath.has(path));if(missing.length){const restored=await window.merci.restoreFiles(missing);restored.map(createItem).filter((value):value is Item=>!!value).forEach(item=>{if(item.path)byPath.set(item.path,item);});}}const ordered=list.paths.map(path=>byPath.get(path)).filter((item):item is Item=>!!item);if(ordered.length){setItems(ordered);const selected=ordered[0];setActiveId(selected.id);setPosition(0);setDuration(0);setPlaying(selected.kind!=="image");setView("player");setDrawer(null);if(selected.path)remember([selected.path]);}else setError("None of the files in this playlist are available. Reopen their folder and add them again.");};
 const removeFromQueue=(id:string)=>{setItems(old=>old.filter(item=>item.id!==id));if(activeId===id){const next=items.find(item=>item.id!==id);if(next)select(next.id);else{setActiveId(null);setPlaying(false);}}};
 const moveQueue=(id:string,direction:number)=>{setItems(old=>{const index=old.findIndex(item=>item.id===id),next=index+direction;if(index<0||next<0||next>=old.length)return old;const copy=[...old];[copy[index],copy[next]]=[copy[next],copy[index]];return copy;});};
 const captureVideoFrame=()=>{const element=media.current as HTMLVideoElement|null;if(!element||!active||active.kind!=="video"||active.thumbnail||!element.videoWidth)return;try{const canvas=document.createElement("canvas");canvas.width=480;canvas.height=Math.round(480*element.videoHeight/element.videoWidth);const context=canvas.getContext("2d");if(!context)return;context.drawImage(element,0,0,canvas.width,canvas.height);const frame=canvas.toDataURL("image/jpeg",.68);setItems(old=>old.map(item=>item.id===active.id?{...item,thumbnail:frame}:item));}catch{/* Some protected codecs do not permit frame extraction. */}};
 const revealControls=()=>{
   setControlsVisible(true);
   if(hideTimer.current!==undefined){window.clearTimeout(hideTimer.current);hideTimer.current=undefined;}
   if(active?.kind==="video"&&playing&&!lyricsOpen){hideTimer.current=window.setTimeout(()=>{setControlsVisible(false);hideTimer.current=undefined;},2600);}
  };
 useEffect(()=>{
  if(hideTimer.current!==undefined){window.clearTimeout(hideTimer.current);hideTimer.current=undefined;}
  if(active?.kind!=="video"||!playing||lyricsOpen){setControlsVisible(true);return;}
  setControlsVisible(true);
  hideTimer.current=window.setTimeout(()=>{setControlsVisible(false);hideTimer.current=undefined;},2600);
  return()=>{if(hideTimer.current!==undefined){window.clearTimeout(hideTimer.current);hideTimer.current=undefined;}};
 },[activeId,active?.kind,playing,lyricsOpen]);

 const enterFullscreen=async()=>{
  if(document.fullscreenElement){try{await document.exitFullscreen();}catch{setError("Could not exit fullscreen mode.");}return;}
  const target=active?.kind==="video"
   ?document.querySelector(".cinema-stage") as HTMLElement|null
   :active?.kind==="image"
    ?document.querySelector(".image-stage img") as HTMLImageElement|null
    :null;
  if(!target)return;
  try{await target.requestFullscreen();}
  catch{setError(active?.kind==="video"?"Could not enter immersive fullscreen mode.":"Could not enter image fullscreen mode.");}
 };
 const snapshot=async()=>{const video=media.current as HTMLVideoElement|null;if(!active||active.kind!=="video"||!video||!video.videoWidth){setError("Open a video and wait for a frame before taking a snapshot.");return;}try{const canvas=document.createElement("canvas");canvas.width=video.videoWidth;canvas.height=video.videoHeight;const context=canvas.getContext("2d");if(!context)throw new Error("Canvas is unavailable.");context.drawImage(video,0,0,canvas.width,canvas.height);const dataUrl=canvas.toDataURL("image/png");if(window.merci?.saveSnapshot){const result=await window.merci.saveSnapshot(dataUrl,(active.name.replace(/\.[^.]+$/,"")||"Merci-Player")+"-snapshot.png");if(!result.canceled)setScanProgress("Snapshot saved to "+(result.filePath??"Pictures"));}else{const link=document.createElement("a");link.href=dataUrl;link.download=(active.name.replace(/\.[^.]+$/,"")||"Merci-Player")+"-snapshot.png";link.click();}}catch{setError("Snapshot could not be created for this video frame.");}};
const togglePip=async()=>{const video=media.current as HTMLVideoElement|null;if(!video||active?.kind!=="video"){setError("Picture-in-Picture is available while a video is playing.");return;}try{if(document.pictureInPictureElement){await document.exitPictureInPicture();setPipActive(false);}else if(video.requestPictureInPicture){await video.requestPictureInPicture();setPipActive(true);}else setError("Picture-in-Picture is not supported by this media engine.");}catch{setError("Could not open Picture-in-Picture for this video.");}};
const toggleAlwaysOnTop=async()=>{if(!window.merci?.setAlwaysOnTop){setError("Always-on-top is available in the desktop application.");return;}try{const enabled=await window.merci.setAlwaysOnTop(!alwaysOnTop);setAlwaysOnTopState(enabled);setScanProgress(enabled?"Merci Player will stay above other windows.":"Always-on-top disabled.");}catch{setError("Could not change the window display mode.");}};
const cycleAB=()=>{if(loopA===null){setLoopA(position);setLoopB(null);setScanProgress("A–B loop start point set.");}else if(loopB===null&&position>loopA){setLoopB(position);setScanProgress("A–B loop range enabled.");}else{setLoopA(null);setLoopB(null);setScanProgress("A–B loop cleared.");}};
const toggleBookmark=()=>{if(!active)return;const key=active.path??active.id;setBookmarks(old=>{const current=old[key]??[];const found=current.some(time=>Math.abs(time-position)<1);const next={...old,[key]:found?current.filter(time=>Math.abs(time-position)>=1):[...current,position].sort((a,b)=>a-b)};try{localStorage.setItem("merci:bookmarks",JSON.stringify(next));}catch{}return next;});setScanProgress("Playback bookmark updated.");};
const setAudioOutput=async(deviceId:string)=>{const element=media.current as (HTMLMediaElement&{setSinkId?:(id:string)=>Promise<void>})|null;if(!element?.setSinkId){setError("Audio output switching is not supported on this system.");return;}try{await element.setSinkId(deviceId);setOutputDevice(deviceId);}catch{setError("Could not switch the audio output device.");}};
const seek=(value:number)=>{const target=media.current;const safe=Math.max(0,Math.min(Number.isFinite(target?.duration)?target!.duration:value,value));if(target)target.currentTime=safe;setPosition(safe);};
 const previewSeek=(event:React.PointerEvent<HTMLInputElement>)=>{
  const rect=event.currentTarget.getBoundingClientRect();if(!rect.width||!duration)return;
  const percent=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),time=percent*duration;
  setSeekPreview({time,percent:percent*100});
  if(previewTimerRef.current!==undefined)window.clearTimeout(previewTimerRef.current);
  previewTimerRef.current=window.setTimeout(()=>{
   previewTimerRef.current=undefined;previewTimeRef.current=time;
   const preview=previewVideoRef.current;
   if(preview&&preview.readyState>=1&&Math.abs(preview.currentTime-time)>.35){try{preview.currentTime=time;}catch{}}
  },140);
 };
 const cycleAspect=()=>{const options=["Default","16:9","4:3","1:1","Fill"];setAspect(value=>options[(options.indexOf(value)+1)%options.length]);};
 const toggleDrawer=(target:Exclude<Drawer,null>)=>{setDrawer(value=>value===target?null:target);setEqOpen(false);setSettings(false);setInfoOpen(false);setMenuOpen(null);};
 const favorite=()=>{if(!active)return;const token=active.path??active.id;setFavorites(old=>{const next=old.includes(token)?old.filter(id=>id!==token):[...old,token];try{localStorage.setItem("merci:favorites",JSON.stringify(next));}catch{}return next;});};
 useEffect(()=>{
  if(active?.kind!=="video"){previewVideoRef.current=null;setVideoPreviewThumb(null);return;}
  const preview=document.createElement("video");preview.muted=true;preview.playsInline=true;preview.preload="metadata";preview.src=active.url;
  const capture=()=>{
   if(!preview.videoWidth||!preview.videoHeight)return;
   try{const width=240,height=Math.max(1,Math.round(width*preview.videoHeight/preview.videoWidth));const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;const context=canvas.getContext("2d");if(!context)return;context.drawImage(preview,0,0,width,height);setVideoPreviewThumb(canvas.toDataURL("image/jpeg",.72));}catch{}
  };
  const ready=()=>{const time=previewTimeRef.current;if(time!==null&&Number.isFinite(preview.duration)){try{preview.currentTime=Math.min(Math.max(0,time),Math.max(0,preview.duration-.1));}catch{}}};
  preview.addEventListener("loadedmetadata",ready);preview.addEventListener("seeked",capture);previewVideoRef.current=preview;preview.load();
  return()=>{preview.removeEventListener("loadedmetadata",ready);preview.removeEventListener("seeked",capture);preview.pause();preview.removeAttribute("src");preview.load();previewVideoRef.current=null;};
 },[activeId,active?.kind,active?.url]);
 useEffect(()=>()=>{if(previewTimerRef.current!==undefined)window.clearTimeout(previewTimerRef.current);},[]);
 useEffect(()=>{if(!active||active.kind==="image")return;const element=media.current;if(!element)return;element.volume=muted?0:volume;element.playbackRate=rate;const output=element as HTMLMediaElement&{setSinkId?:(id:string)=>Promise<void>};if(outputDevice!=="default"&&output.setSinkId)void output.setSinkId(outputDevice).catch(()=>setError("Could not switch the audio output device."));if(playing)void element.play().then(()=>audioContext.current?.resume()).catch(()=>{setPlaying(false);setError("This file could not be played by the current media engine.");});else element.pause();},[activeId,playing,volume,muted,rate,outputDevice]);
 useEffect(()=>{if(!window.merci)return;
  // Keep background tag scanning off the playback path. While a song is playing,
  // only fetch metadata for that active song; resume library enrichment when paused.
  const eligible=playing
   ? (active?.kind==="audio"?items.filter(item=>item.id===activeId):[])
   : items.filter(item=>item.kind==="audio");
  const pending=eligible.filter(item=>item.kind==="audio"&&item.path&&!item.metadataLoaded&&!metadataJobs.current.has(item.id)&&!metadataActive.current.has(item.id)).slice(0,Math.max(0,(playing?1:2)-metadataActive.current.size));
  for(const item of pending){metadataJobs.current.add(item.id);metadataActive.current.add(item.id);void window.merci.getMetadata(item.path!).then(info=>{setItems(old=>old.map(entry=>entry.id===item.id?{...entry,info,thumbnail:info?.artwork??entry.thumbnail,metadataLoaded:true}:entry));}).catch(()=>{setItems(old=>old.map(entry=>entry.id===item.id?{...entry,metadataLoaded:true}:entry));}).finally(()=>{metadataActive.current.delete(item.id);});}
 },[items,playing,activeId,active?.kind]);
 useEffect(()=>{
  if(!window.merci?.getArtwork)return;
  const eligible=playing?items.filter(item=>item.id===activeId&&item.kind==="audio"):items.filter(item=>item.kind==="audio");
  const pending=eligible.filter(item=>item.path&&item.metadataLoaded&&!item.info?.artwork&&!item.thumbnail&&!item.artworkAttempted&&!artworkJobs.current.has(item.id)&&!artworkActive.current.has(item.id)).slice(0,Math.max(0,1-artworkActive.current.size));
  for(const item of pending){
   artworkJobs.current.add(item.id);artworkActive.current.add(item.id);
   const identity=lyricsIdentityFor(item);
   void window.merci.getArtwork({title:identity.title,artist:identity.artist||"",album:identity.album||undefined})
    .then(result=>setItems(old=>old.map(entry=>entry.id===item.id?{...entry,thumbnail:result.artwork??entry.thumbnail,artworkAttempted:true}:entry)))
    .catch(()=>setItems(old=>old.map(entry=>entry.id===item.id?{...entry,artworkAttempted:true}:entry)))
    .finally(()=>{artworkActive.current.delete(item.id);artworkJobs.current.delete(item.id);});
  }
 },[items,playing,activeId]);

 useEffect(()=>{if(playing&&active?.kind==="video")return;
  // Generate library previews in the background. Defer only while the active video
  // is playing so thumbnail decoding never competes with the foreground video.
  const videoItems=items.filter(item=>item.kind==="video"&&!item.thumbnail&&!item.thumbnailAttempted&&!thumbnailJobs.current.has(item.id)&&!thumbnailActive.current.has(item.id)).slice(0,Math.max(0,1-thumbnailActive.current.size));
  for(const item of videoItems){thumbnailJobs.current.add(item.id);thumbnailActive.current.add(item.id);void createVideoThumbnail(item.url).then(thumbnail=>{setItems(old=>old.map(entry=>entry.id===item.id?{...entry,thumbnail:thumbnail??entry.thumbnail,thumbnailAttempted:true}:entry));}).finally(()=>{thumbnailActive.current.delete(item.id);});}
 },[items,playing,active?.kind]);
 useEffect(()=>{
 const track=active;
 if(!track||track.kind==="image"){lyricsRequestKey.current="";setLyricsData(null);setLyricsLoading(false);return;}
 const title=lyricsIdentity?.title||track.name.replace(/\.[^.]+$/,"").trim();
 const artist=lyricsIdentity?.artist||"";
 const album=lyricsIdentity?.album||"";
 const trackDuration=track.info?.duration??(Number.isFinite(duration)&&duration>0?duration:undefined);
 const key=[track.path??track.id,title,artist,album,trackDuration??""].join("|");
 if(lyricsRequestKey.current===key)return;
 lyricsRequestKey.current=key;let cancelled=false;setLyricsLoading(true);setLyricsData(null);
 const customKey=normalizeLyricsKey(title,artist,album);
 try{
  const saved=JSON.parse(localStorage.getItem("merci:custom-lyrics")||"{}") as Record<string,{syncedLyrics?:string;plainLyrics?:string;trackName?:string;artistName?:string}>;
  const matchingCustoms=Object.values(saved).filter(value=>normalizeLyricsKey(value.trackName||"",value.artistName||"")===normalizeLyricsKey(title,artist));
  const custom=saved[customKey]??(matchingCustoms.length===1?matchingCustoms[0]:undefined);
  if(custom&&typeof custom.syncedLyrics==="string"&&custom.syncedLyrics.trim()){
   setLyricsData({status:"found",trackName:custom.trackName||title,artistName:custom.artistName||artist,plainLyrics:custom.plainLyrics||null,syncedLyrics:custom.syncedLyrics,source:"Your manual synchronisation"});
   setLyricsMode("synced");setLyricsLoading(false);
   return()=>{cancelled=true;};
  }
 }catch{/* Ignore malformed custom lyrics cache. */}
 if(!window.merci?.getLyrics){setLyricsLoading(false);setLyricsData({status:"error",message:"Lyrics lookup is available in the desktop application."});return;}
 // Start LRCLIB lookup from filename identity immediately; embedded tags can refine the match later.
 void window.merci.getLyrics({title,artist:artist||undefined,album:album||undefined,duration:trackDuration,filePath:track.path}).then(result=>{
  if(cancelled)return;
  setLyricsData(result);setLyricsMode(result.syncedLyrics?"synced":"plain");
  if(result.status==="found"&&result.savedPath)setScanProgress("Lyrics found and saved for faster future playback.");
 }).catch(()=>{if(!cancelled)setLyricsData({status:"error",message:"Could not reach LRCLIB. Check your internet connection."});}).finally(()=>{if(!cancelled)setLyricsLoading(false);});
 return()=>{cancelled=true;};
},[activeId,active?.kind,active?.name,active?.metadataLoaded,lyricsIdentity?.title,lyricsIdentity?.artist,lyricsIdentity?.album,active?.info?.duration,duration,lyricsRetry]);
 useEffect(()=>{const session=navigator.mediaSession;if(!session)return;const title=(active?.info?.title||active?.name||"Merci Player").replace(/\.[^.]+$/,"");const art=active?.thumbnail?[{src:active.thumbnail,sizes:"512x512",type:active.thumbnail.startsWith("data:image/png")?"image/png":active.thumbnail.startsWith("data:image/svg+xml")?"image/svg+xml":"image/jpeg"}]:[];try{session.metadata=new MediaMetadata({title,artist:active?.info?.artist||"Merci Player",album:active?.info?.album||"",artwork:art});session.playbackState=playing?"playing":"paused";}catch{}const actions:{action:MediaSessionAction;handler:MediaSessionActionHandler}[]=[{action:"play",handler:()=>setPlaying(true)},{action:"pause",handler:()=>setPlaying(false)},{action:"stop",handler:stop},{action:"previoustrack",handler:()=>step(-1)},{action:"nexttrack",handler:()=>step(1)},{action:"seekbackward",handler:d=>{if(media.current)media.current.currentTime=Math.max(0,media.current.currentTime-(d.seekOffset??10));}},{action:"seekforward",handler:d=>{if(media.current)media.current.currentTime=Math.min(media.current.duration||Infinity,media.current.currentTime+(d.seekOffset??10));}},{action:"seekto",handler:d=>{if(media.current&&d.seekTime!==undefined)media.current.currentTime=d.seekTime;}}];actions.forEach(entry=>{try{session.setActionHandler(entry.action,entry.handler);}catch{}});return()=>actions.forEach(entry=>{try{session.setActionHandler(entry.action,null);}catch{}});},[active?.id,active?.name,active?.thumbnail,active?.info,playing,step]);
 useEffect(()=>{const session=navigator.mediaSession;if(session&&duration>0&&Number.isFinite(position)){try{session.setPositionState({duration,playbackRate:rate,position:Math.min(position,duration)});}catch{}}},[position,duration,rate]);
useEffect(()=>{const refresh=async()=>{try{const devices=await navigator.mediaDevices?.enumerateDevices();setAudioOutputs((devices??[]).filter(device=>device.kind==="audiooutput"));}catch{setAudioOutputs([]);}};void refresh();navigator.mediaDevices?.addEventListener?.("devicechange",refresh);return()=>navigator.mediaDevices?.removeEventListener?.("devicechange",refresh);},[]);
useEffect(()=>{if(!sleepMinutes)return;const timer=window.setTimeout(()=>{setPlaying(false);setSleepMinutes(0);setScanProgress("Sleep timer paused playback.");},sleepMinutes*60_000);return()=>window.clearTimeout(timer);},[sleepMinutes]);
useEffect(()=>{const video=media.current as HTMLVideoElement|null;if(!video)return;const enter=()=>setPipActive(true),leave=()=>setPipActive(false);video.addEventListener("enterpictureinpicture",enter);video.addEventListener("leavepictureinpicture",leave);return()=>{video.removeEventListener("enterpictureinpicture",enter);video.removeEventListener("leavepictureinpicture",leave);};},[activeId]);
useEffect(()=>{const video=media.current as HTMLVideoElement|null;if(!video||active?.kind!=="video")return;for(const track of Array.from(video.textTracks)){track.mode=captions?"showing":"disabled";}},[activeId,captions,active?.kind]);
 const sessionReady=useRef(false);
 useEffect(()=>{let cancelled=false;const queuePaths=readStore<string[]>("merci:session-queue",[]);const recent=readStore<string[]>("merci:recent",[]);const paths=queuePaths.length?queuePaths:recent;if(!window.merci||!paths.length){sessionReady.current=true;return()=>{cancelled=true;};}void window.merci.restoreFiles(paths).then(files=>{if(cancelled)return;const restored=files.map(createItem).filter((item):item is Item=>!!item);const byPath=new Map(restored.filter(item=>item.path).map(item=>[item.path!,item]));const ordered=paths.map(path=>byPath.get(path)).filter((item):item is Item=>!!item);setItems(ordered);const lastPath=readStore<string|null>("merci:session-active",null);const selected=ordered.find(item=>item.path===lastPath)??ordered[0];if(selected){setActiveId(selected.id);setPlaying(false);setView("player");sessionReady.current=true;}else if(paths.length===0){sessionReady.current=true;}}).catch(()=>{});return()=>{cancelled=true;};},[]);
 useEffect(()=>{if(!sessionReady.current)return;const paths=items.map(item=>item.path).filter((path):path is string=>!!path);try{localStorage.setItem("merci:session-queue",JSON.stringify(paths));const activePath=items.find(item=>item.id===activeId)?.path??null;localStorage.setItem("merci:session-active",JSON.stringify(activePath));}catch{}},[items,activeId]);

 useEffect(()=>{try{localStorage.setItem("merci:playlists",JSON.stringify(playlists));}catch{}},[playlists]);
 useEffect(()=>{try{localStorage.setItem("merci:playback-settings",JSON.stringify({volume,muted,rate,repeat,shuffle,eqEnabled,eqGains}));}catch{}},[volume,muted,rate,repeat,shuffle,eqEnabled,eqGains]);
 useEffect(()=>{try{localStorage.setItem("merci:theme",theme);}catch{}},[theme]);
 useEffect(()=>{try{localStorage.setItem("merci:density",density);}catch{}},[density]);
 useEffect(()=>{try{localStorage.setItem("merci:replaygain-enabled",JSON.stringify(replayGainEnabled));}catch{}},[replayGainEnabled]);
 useEffect(()=>{try{localStorage.setItem("merci:visualizer",visualizer);}catch{}},[visualizer]);
 useEffect(()=>{
  if(!active||!playing||active.kind==="image")return;
  const key=active.path??active.id;
  if(playedStatKey.current===key)return;
  playedStatKey.current=key;
  const saved=readStore<Record<string,{plays?:number;lastPlayed?:number;rating?:number}>>("merci:media-stats",{});
  const previous=saved[key]||{};
  saved[key]={...previous,plays:(previous.plays||0)+1,lastPlayed:Date.now()};
  try{localStorage.setItem("merci:media-stats",JSON.stringify(saved));}catch{}
 },[activeId,playing]);
 useEffect(()=>{
  if(!scanProgress||scanBusy&&scanProgress==="Opening media folder…")return;
  const timer=window.setTimeout(()=>setScanProgress(""),1750);
  return()=>window.clearTimeout(timer);
 },[scanProgress,scanBusy]);

 useEffect(()=>{try{localStorage.setItem("merci:favorites",JSON.stringify(favorites));}catch{}},[favorites]);
 useEffect(()=>{const element=media.current;if(!element)return;
 let restored=false;let lastPersist=0;let lastUiUpdate=0;
 const time=()=>{const current=element.currentTime||0;if(loopA!==null&&loopB!==null&&current>=loopB){element.currentTime=loopA;setPosition(loopA);return;}const now=performance.now();if(now-lastUiUpdate>=200){lastUiUpdate=now;setPosition(current);}if(active?.path&&current-lastPersist>=3){lastPersist=current;const saved=readStore<Record<string,number>>("merci:resume",{});saved[active.path]=current;const entries=Object.entries(saved).sort((a,b)=>b[1]-a[1]).slice(0,100);try{localStorage.setItem("merci:resume",JSON.stringify(Object.fromEntries(entries)));}catch{}}};
 const loaded=()=>{const next=Number.isFinite(element.duration)?element.duration:0;setDuration(next);if(!restored){restored=true;if(active?.path&&next>20){const saved=readStore<Record<string,number>>("merci:resume",{});const resume=saved[active.path]??0;if(resume>10&&resume<next-8){element.currentTime=resume;setPosition(resume);}}}};
 const updateBuffered=()=>{const length=element.buffered.length;if(!length||!Number.isFinite(element.duration)||element.duration<=0){setBuffered(0);return;}const end=element.buffered.end(length-1);setBuffered(Math.max(0,Math.min(100,end/element.duration*100)));};
 const ended=()=>{if(loopA!==null&&loopB!==null){element.currentTime=loopA;void element.play();}else if(repeat){element.currentTime=0;void element.play();}else step(1);};
 element.addEventListener("timeupdate",time);element.addEventListener("loadedmetadata",loaded);element.addEventListener("durationchange",loaded);element.addEventListener("progress",updateBuffered);element.addEventListener("ended",ended);loaded();updateBuffered();
 return()=>{element.removeEventListener("timeupdate",time);element.removeEventListener("loadedmetadata",loaded);element.removeEventListener("durationchange",loaded);element.removeEventListener("progress",updateBuffered);element.removeEventListener("ended",ended);};
},[activeId,active?.path,repeat,step,loopA,loopB]);
useEffect(()=>{
  const element=media.current;
  if(!lyricsOpen||!playing||!element||!active||active.kind==="image")return;
  let frame=0,last=0;
  const tick=(now:number)=>{
    if(now-last>=60){const current=element.currentTime;if(Number.isFinite(current))setPosition(current);last=now;}
    frame=window.requestAnimationFrame(tick);
  };
  frame=window.requestAnimationFrame(tick);
  return()=>window.cancelAnimationFrame(frame);
 },[lyricsOpen,playing,activeId]);
 /* Playback position is updated by the media element timeupdate event above. Avoid a 30fps React render loop. */
 useEffect(()=>{const target=media.current;if(!target||!active||active.kind!=="audio")return;const Ctx=window.AudioContext;if(!Ctx)return;try{const context=new Ctx();const source=context.createMediaElementSource(target);const chain=EQ_FREQS.map(freq=>{const node=context.createBiquadFilter();node.type="peaking";node.frequency.value=freq;node.Q.value=1;return node;});const meter=context.createAnalyser();meter.fftSize=256;const output=context.createGain();source.connect(chain[0]);chain.forEach((node,index)=>node.connect(chain[index+1]??meter));meter.connect(output);output.connect(context.destination);audioContext.current=context;analyser.current=meter;outputGain.current=output;filters.current=chain;if(playing)void context.resume();return()=>{source.disconnect();chain.forEach(node=>node.disconnect());meter.disconnect();output.disconnect();void context.close();audioContext.current=null;analyser.current=null;outputGain.current=null;filters.current=[];};}catch{setError("Audio processing could not be initialized for this media.");}},[activeId]);
 useEffect(()=>{filters.current.forEach((node,index)=>{node.gain.value=eqEnabled?eqGains[index]:0;});},[eqEnabled,eqGains,activeId]);
 useEffect(()=>{
  const track=active?.info?.replayGainTrackDb,album=active?.info?.replayGainAlbumDb;
  const db=typeof track==="number"?track:typeof album==="number"?album:0;
  const safeDb=replayGainEnabled?Math.max(-24,Math.min(6,db)):0;
  const gain=Math.pow(10,safeDb/20);
  const output=outputGain.current;
  if(output&&audioContext.current)output.gain.setTargetAtTime(gain,audioContext.current.currentTime,.08);
 },[activeId,active?.info?.replayGainTrackDb,active?.info?.replayGainAlbumDb,replayGainEnabled]);
 useEffect(()=>{const meter=analyser.current;if(!meter||active?.kind!=="audio"||!playing||lyricsOpen)return;const bins=new Uint8Array(meter.frequencyBinCount);const timer=window.setInterval(()=>{meter.getByteFrequencyData(bins);setSpectrum(Array.from({length:24},(_,index)=>{const start=Math.floor(index*bins.length/24),end=Math.max(start+1,Math.floor((index+1)*bins.length/24));let total=0;for(let i=start;i<end;i++)total+=bins[i];return Math.max(3,Math.round(total/(end-start)/255*42));}));},240);return()=>window.clearInterval(timer);},[activeId,active?.kind,playing,lyricsOpen]);
 useEffect(()=>{let cancelled=false;setSubtitle(null);if(active?.kind==="video"&&active.path&&window.merci?.findSubtitle){void window.merci.findSubtitle(active.path).then(found=>{if(!cancelled&&found){setSubtitle({name:found.name,content:found.content,path:found.path});setCaptions(true);}});}return()=>{cancelled=true;};},[activeId]);
 useEffect(()=>{if(!subtitle){setSubtitleUrl(null);return;}const url=URL.createObjectURL(new Blob([toVtt(subtitle.content,subtitleDelay)],{type:"text/vtt"}));setSubtitleUrl(url);return()=>URL.revokeObjectURL(url);},[subtitle,subtitleDelay]);
 useEffect(()=>{const tracks=(media.current as HTMLVideoElement|null)?.textTracks;if(tracks?.length)for(let index=0;index<tracks.length;index++)tracks[index].mode=captions?"showing":"hidden";},[subtitleUrl,captions,activeId]);
 useEffect(()=>{
  const onFull=()=>{
   const stage=document.querySelector(".cinema-stage");
   const videoFullscreen=active?.kind==="video"&&!!stage&&document.fullscreenElement===stage;
   setFullscreen(videoFullscreen);
   if(hideTimer.current!==undefined){window.clearTimeout(hideTimer.current);hideTimer.current=undefined;}
   setControlsVisible(true);
   if(videoFullscreen&&playing&&!lyricsOpen){hideTimer.current=window.setTimeout(()=>{setControlsVisible(false);hideTimer.current=undefined;},2600);}
  };
  document.addEventListener("fullscreenchange",onFull);
  return()=>{
   document.removeEventListener("fullscreenchange",onFull);
   if(hideTimer.current!==undefined)window.clearTimeout(hideTimer.current);
  };
 },[active?.kind,playing,lyricsOpen]);
 useEffect(()=>{
  if(hideTimer.current!==undefined){window.clearTimeout(hideTimer.current);hideTimer.current=undefined;}
  setControlsVisible(true);
  return()=>{if(hideTimer.current!==undefined)window.clearTimeout(hideTimer.current);};
 },[activeId,active?.kind]);
 useEffect(()=>{const listener=(event:KeyboardEvent)=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"){event.preventDefault();event.stopPropagation();setCommandOpen(true);}};window.addEventListener("keydown",listener,true);return()=>window.removeEventListener("keydown",listener,true);},[]);
 useEffect(()=>{const onOutside=(event:PointerEvent)=>{const target=event.target as HTMLElement;if(target.closest("[data-floating], [data-panel-toggle], .menu-wrap"))return;setEqOpen(false);setSettings(false);setInfoOpen(false);setMenuOpen(null);};document.addEventListener("pointerdown",onOutside);return()=>document.removeEventListener("pointerdown",onOutside);},[]);
 useEffect(()=>{const key=(event:KeyboardEvent)=>{const target=event.target as HTMLElement;if(["INPUT","TEXTAREA","SELECT"].includes(target?.tagName)||target?.isContentEditable)return;const key=event.key.toLowerCase();if(!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.shiftKey){const custom=readStore<Record<string,string>>("merci:custom-shortcuts",{});const pressed=event.key===" "?"space":key;const action=Object.entries(custom).find(([,value])=>value.toLowerCase()===pressed)?.[0];if(action==="playPause"){event.preventDefault();toggle();return;}if(action==="next"){step(1);return;}if(action==="previous"){step(-1);return;}if(action==="lyrics"){setLyricsOpen(value=>!value);return;}if(action==="queue"){toggleDrawer("queue");return;}}if(event.code==="Space"){event.preventDefault();toggle();return;}if(event.ctrlKey&&key==="o"){event.preventDefault();if(event.altKey)return;if(event.shiftKey){if(!window.merci)void scanFolder();}else void openFiles();return;}if(event.ctrlKey&&key==="l"){event.preventDefault();setView("library");return;}if(event.ctrlKey&&event.shiftKey&&key==="p"){event.preventDefault();createPlaylist();return;}if(key==="n"||event.key==="PageDown"){step(1);return;}if(key==="p"||event.key==="PageUp"){step(-1);return;}if(key==="m"){setMuted(value=>!value);return;}if(key==="a"){cycleAspect();return;}if(key==="f"){enterFullscreen();return;}if(key==="s"){stop();return;}if(key==="v"){setCaptions(value=>!value);return;}if(event.key==="ArrowRight"&&media.current){media.current.currentTime=Math.min(media.current.duration||Infinity,media.current.currentTime+(event.shiftKey?10:event.ctrlKey?60:5));return;}if(event.key==="ArrowLeft"&&media.current){media.current.currentTime=Math.max(0,media.current.currentTime-(event.shiftKey?10:event.ctrlKey?60:5));return;}if(event.key==="ArrowUp"){event.preventDefault();setVolume(value=>Math.min(1,value+.05));setMuted(false);return;}if(event.key==="ArrowDown"){event.preventDefault();setVolume(value=>Math.max(0,value-.05));return;}if(key==="]"||key==="="&&event.shiftKey){setRate(value=>Math.min(2,Math.round((value+.1)*10)/10));return;}if(key==="["){setRate(value=>Math.max(.25,Math.round((value-.1)*10)/10));return;}if(key==="="){setRate(1);return;}if(key==="e"&&media.current&&active?.kind==="video"){event.preventDefault();if(playing){setPlaying(false);}else media.current.currentTime=Math.min(media.current.duration||Infinity,media.current.currentTime+1/30);return;}if(key==="r"){cycleAB();return;}if(event.ctrlKey&&key==="b"){event.preventDefault();toggleBookmark();return;}if(key==="i"){setInfoOpen(value=>!value);setSettings(false);setEqOpen(false);return;}if(key==="l"&&(active?.kind==="audio"||active?.kind==="video")){setLyricsOpen(value=>!value);return;}if(event.key==="?"){setShortcutsOpen(value=>!value);return;}if(event.ctrlKey&&event.shiftKey&&key==="s"){event.preventDefault();void snapshot();return;}if(key==="t"){toggleDrawer("queue");return;}if(event.key==="Escape"){setEqOpen(false);setSettings(false);setInfoOpen(false);setShortcutsOpen(false);setDrawer(null);setMenuOpen(null);}};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[toggle,step,openFiles,scanFolder,createPlaylist,cycleAspect,enterFullscreen,stop,cycleAB,toggleBookmark,snapshot,toggleDrawer,active,playing]);
 useEffect(()=>{const off=window.merci?.onOpenFiles(files=>{if(files.length)addFiles(files);});window.merci?.ready();return()=>off?.();},[addFiles]);
 useEffect(()=>window.merci?.onFolderUpdated?.((update)=>{
  const root=update.root.replace(/[\\/]+$/,"").toLowerCase();
  const isInside=(filePath:string)=>{const normal=filePath.toLowerCase();return normal===root||normal.startsWith(root+"\\")||normal.startsWith(root+"/");};
  setItems(old=>{
   const existing=new Map(old.filter(item=>item.path&&isInside(item.path)).map(item=>[item.path!.toLowerCase(),item]));
   const refreshed=update.files.map(file=>existing.get(file.path.toLowerCase())??createItem(file)).filter((item):item is Item=>!!item);
   const preserved=old.filter(item=>!item.path||!isInside(item.path));
   return [...preserved,...refreshed];
  });
  setScanProgress("A watched media folder was updated.");
 }),[]);
 useEffect(()=>window.merci?.onMenu(action=>{if(action==="open"||action==="open-multiple")void openFiles();if(action==="open-folder")void scanFolder();if(action==="play-pause")toggle();if(action==="stop")stop();if(action==="fullscreen")enterFullscreen();}),[openFiles,toggle,scanFolder,stop,enterFullscreen]);
 const itemArt=(item:Item)=>{
  const custom=readStore<Record<string,string>>("merci:artwork-overrides",{});
  const artwork=custom[item.path??item.id]||item.thumbnail||item.info?.artwork||(item.kind==="image"?item.url:null);
  if(artwork)return artwork;
  if(item.kind==="audio")return "./merci-player-cover.svg";
  if(item.kind!=="video")return null;
  const title=(item.info?.title||item.name.replace(/\.[^.]+$/,"")).trim();
  const safe=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480"><defs><linearGradient id="v" x2="1" y2="1"><stop stop-color="#1a3025"/><stop offset="1" stop-color="#080d0a"/></linearGradient><radialGradient id="g"><stop stop-color="#9ad5a7" stop-opacity=".28"/><stop offset="1" stop-color="#9ad5a7" stop-opacity="0"/></radialGradient></defs><rect width="720" height="480" fill="url(#v)"/><circle cx="360" cy="190" r="230" fill="url(#g)"/><g fill="none" stroke="#a6c9ac" stroke-opacity=".3"><path d="M0 80H720M0 400H720M90 0V480M630 0V480"/><circle cx="360" cy="190" r="116"/><circle cx="360" cy="190" r="88"/></g><circle cx="360" cy="190" r="38" fill="#a7c9ad" fill-opacity=".16" stroke="#b6d8bb" stroke-opacity=".8"/><path d="M350 168L383 190L350 212Z" fill="#e8f2e9"/><text x="42" y="360" fill="#f1f6f1" font-family="Segoe UI,Arial,sans-serif" font-size="26" font-weight="700">'+safe(title.slice(0,42))+'</text><text x="44" y="392" fill="#9bb7a0" font-family="Segoe UI,Arial,sans-serif" font-size="12" letter-spacing="3">VIDEO PREVIEW · MERCI PLAYER</text></svg>';
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
 };
 const titleFor=(item:Item)=>{
  const override=readStore<Record<string,{title?:string}>>("merci:metadata-overrides",{});
  return override[item.path??item.id]?.title||item.info?.title||(item.kind==="video"?lyricsIdentityFor(item).title:item.name.replace(/\.[^.]+$/,""));
 };
 const lyricsLines=useMemo(()=>{const synced=parseLrc(lyricsData?.syncedLyrics||"");if(lyricsMode==="synced"&&synced.some(line=>line.time!==null))return synced;return parseLrc(lyricsData?.plainLyrics||lyricsData?.syncedLyrics||"");},[lyricsData,lyricsMode]);
 const lyricsSyncKey=lyricsIdentity?normalizeLyricsKey(lyricsIdentity.title,lyricsIdentity.artist,lyricsIdentity.album):"";
 const lyricOffset=lyricsOffsets[lyricsSyncKey]??0;
 const lyricPlaybackPosition=Math.max(0,position-lyricOffset);
 let currentLyricIndex=-1;for(let index=0;index<lyricsLines.length;index++){if(lyricsLines[index].time!==null&&lyricsLines[index].time!<=lyricPlaybackPosition)currentLyricIndex=index;}
 useEffect(()=>{if(!lyricsOpen||currentLyricIndex<0)return;activeLyricRef.current?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"center",inline:"nearest"});},[lyricsOpen,currentLyricIndex,lyricsLines.length]);
 const findLyrics=()=>{lyricsRequestKey.current="";setLyricsRetry(value=>value+1);setLyricsOpen(true);};
 const adjustLyricsSync=(delta:number)=>{if(!lyricsSyncKey)return;setLyricsOffsets(old=>{const next={...old,[lyricsSyncKey]:Math.max(-15,Math.min(15,Math.round(((old[lyricsSyncKey]??0)+delta)*1000)/1000))};try{localStorage.setItem("merci:lyrics-offsets",JSON.stringify(next));}catch{}return next;});};
 useEffect(()=>{const retryWhenOnline=()=>{if(!navigator.onLine)return;lyricsRequestKey.current="";setLyricsRetry(value=>value+1);};window.addEventListener("online",retryWhenOnline);return()=>window.removeEventListener("online",retryWhenOnline);},[]);
 
 const toggleLyricsFullscreen=async()=>{
  const stage=document.querySelector(".lyrics-stage") as HTMLElement|null;
  if(!stage)return;
  try{
   if(document.fullscreenElement===stage)await document.exitFullscreen();
   else await stage.requestFullscreen();
  }catch{setError("Could not enter lyrics fullscreen mode.");}
 };
 const renderLyricsStage=(videoOverlay=false)=>!active?null:(
  <div className={videoOverlay?"lyrics-stage video-lyrics-stage":"lyrics-stage"} style={{"--lyrics-backdrop-brightness":String(lyricsBackdropBrightness/100)} as React.CSSProperties}>
   <div className="lyrics-backdrop" aria-hidden="true" style={{backgroundImage:!videoOverlay&&(active.thumbnail||itemArt(active))?"url("+JSON.stringify(active.thumbnail||itemArt(active))+")":undefined}}/>
   <header className="lyrics-header">
    <button className="lyrics-back" onClick={()=>setLyricsOpen(false)}><ChevronLeft size={17}/> Back to player</button>
    <div className="lyrics-track"><div className="lyrics-cover">{itemArt(active)?<img src={itemArt(active)!} alt=""/>:<AudioWaveform size={25}/>}</div>
     <div><span>NOW PLAYING</span><small className="lyrics-source">{lyricsData?.source||"LRCLIB lookup"}</small><h2>{lyricsData?.trackName||lyricsIdentity?.title||titleFor(active)}</h2><p>{lyricsData?.artistName||lyricsIdentity?.artist||"Unknown artist"}</p></div>
    </div>
    <div className="lyrics-actions">
     <button className={lyricsMode==="synced"?"selected":""} disabled={!lyricsData?.syncedLyrics} onClick={()=>setLyricsMode("synced")}>SYNCED</button>
     <button className={lyricsMode==="plain"?"selected":""} disabled={!lyricsData?.plainLyrics} onClick={()=>setLyricsMode("plain")}>PLAIN</button>
     <button className="lyrics-editor-button" onClick={()=>setLyricsEditorOpen(true)} >CREATE SYNC</button>
     <button onClick={()=>setLyricsFontSize(value=>Math.max(28,value-4))} disabled={lyricsFontSize<=28}>A−</button>
     <button onClick={()=>setLyricsFontSize(value=>Math.min(68,value+4))} disabled={lyricsFontSize>=68}>A+</button>
     <button className={lyricsAlign==="left"?"selected":""} onClick={()=>setLyricsAlign(value=>value==="center"?"left":"center")}>Align</button>
     <button onClick={findLyrics} disabled={lyricsLoading} title="Search lyrics again"><RotateCw size={15}/></button>
     <button className="lyrics-fullscreen-exit" onClick={()=>void toggleLyricsFullscreen()} title="Toggle fullscreen lyrics"><Maximize size={15}/> FULLSCREEN</button>{videoOverlay&&<button className="lyrics-fullscreen-exit" onClick={enterFullscreen} title="Exit video fullscreen"><Minimize size={15}/> EXIT VIDEO</button>}
    </div>
   </header>
   {lyricsLoading?<div className="lyrics-empty"><AudioWaveform size={28}/><strong>Finding lyrics…</strong><span>Checking your saved lyrics and LRCLIB</span></div>
    :lyricsLines.length>0?<div className="lyrics-scroll" style={{textAlign:lyricsAlign}}>{lyricsLines.map((line,index)=><div key={index} ref={index===currentLyricIndex?activeLyricRef:undefined} className={index===currentLyricIndex?"lyric-line current":line.time===null?"lyric-line unsynced":index<currentLyricIndex?"lyric-line past":index===currentLyricIndex+1?"lyric-line next":index===currentLyricIndex+2?"lyric-line near":"lyric-line future"} style={{fontSize:"clamp(20px, "+(lyricsFontSize/16)+"vw, "+lyricsFontSize+"px)",textAlign:lyricsAlign}} onClick={()=>line.time!==null&&seek(Math.max(0,line.time+lyricOffset))}>{line.text}</div>)}</div>
    :<div className="lyrics-empty"><Subtitles size={30}/><strong>{lyricsData?.status==="instrumental"?"Instrumental track":lyricsData?.status==="not-found"?"Lyrics not found":lyricsData?.status==="error"?"Lyrics unavailable":"No lyrics available"}</strong><span>{lyricsData?.message||"Search online for lyrics, or create sync timings for your own lyrics."}</span><button className="open-button" onClick={findLyrics} disabled={lyricsLoading}>Find lyrics online</button><button className="lyrics-create-sync" onClick={()=>setLyricsEditorOpen(true)}>Create sync</button></div>}
   <footer className="lyrics-footer">
    <div className="lyrics-appearance"><span>BACKGROUND</span><input aria-label="Lyrics background brightness" type="range" min="25" max="80" value={lyricsBackdropBrightness} onChange={event=>setLyricsBackdropBrightness(Number(event.target.value))}/><strong>{lyricsBackdropBrightness}%</strong></div>
    <div className="lyrics-sync" aria-label="Lyrics timing adjustment">
     <span>SYNC</span>
     <button onClick={()=>adjustLyricsSync(-1)} title="Move lyrics earlier by one second">−1s</button>
     <button onClick={()=>adjustLyricsSync(-0.5)} title="Move lyrics earlier by half a second">−500ms</button>
     <button onClick={()=>adjustLyricsSync(-0.1)} title="Move lyrics earlier by 100 milliseconds">−100ms</button>
     <button onClick={()=>adjustLyricsSync(-0.05)} title="Move lyrics earlier by 50 milliseconds">−50ms</button>
     <strong title="Current lyrics offset">{lyricOffset>0?"+":""}{Math.round(lyricOffset*1000)}ms</strong>
     <button onClick={()=>adjustLyricsSync(0.05)} title="Delay lyrics by 50 milliseconds">+50ms</button>
     <button onClick={()=>adjustLyricsSync(0.1)} title="Delay lyrics by 100 milliseconds">+100ms</button>
     <button onClick={()=>adjustLyricsSync(0.5)} title="Delay lyrics by half a second">+500ms</button>
     <button onClick={()=>adjustLyricsSync(1)} title="Delay lyrics by one second">+1s</button>
     <button className="sync-reset" onClick={()=>adjustLyricsSync(-lyricOffset)} disabled={lyricOffset===0}>Reset</button>
    </div>
    <div className="lyrics-playback"><button className="icon-button" onClick={()=>step(-1)}><SkipBack size={18}/></button><button className="main-play" onClick={toggle}>{playing?<Pause size={19}/>:<Play size={19}/>}</button><button className="icon-button" onClick={()=>step(1)}><SkipForward size={18}/></button><span className="lyrics-track-time">{stamp(position)} / {stamp(duration)}</span><button className="icon-button" onClick={()=>setVolume(value=>Math.max(0,value-0.05))}><VolumeX size={17}/></button><button className="icon-button" onClick={()=>{setVolume(value=>Math.min(1,value+0.05));setMuted(false);}}><Volume2 size={17}/></button></div>
   </footer>
  </div>
 );
 const mediaStyle={objectFit:(aspect==="Fill"?"cover":"contain") as "cover"|"contain",filter:videoBrightness!==100||videoContrast!==100||videoSaturation!==100?`brightness(${videoBrightness/100}) contrast(${videoContrast/100}) saturate(${videoSaturation/100})`:"none",transform:videoRotation?`rotate(${videoRotation}deg)`:"none",transformOrigin:"center"};
 const paletteCommands:PaletteCommand[]=[
  {id:"open",title:"Open media",description:"Choose one or more local media files",keywords:"file audio video image",shortcut:"Ctrl + O",run:()=>void openFiles()},
  {id:"folder",title:"Scan media folder",description:"Add media from a folder or shared network location",keywords:"directory library nas network",shortcut:"Ctrl + Shift + O",run:()=>void scanFolder()},
  {id:"library",title:"Open library",description:"Browse your media collection",keywords:"collection tracks browse",shortcut:"Ctrl + L",run:()=>setView("library")},
  {id:"studio",title:"Open Media Studio",description:"Manage ratings, artwork, metadata and smart collections",keywords:"artist album genre tools",run:()=>setStudioOpen(true)},
  {id:"queue",title:"Open playback queue",description:"View and reorder queued media",keywords:"tracks playlist",shortcut:"T",run:()=>toggleDrawer("queue")},
  {id:"playlists",title:"Open playlists",description:"Manage saved playlists",keywords:"collection mix",run:()=>toggleDrawer("playlists")},
  {id:"equalizer",title:"Open equalizer",description:"Adjust the 10-band audio equalizer",keywords:"sound bass treble",run:()=>setEqOpen(true)},
  {id:"lyrics",title:"Open lyrics",description:"Show synchronized lyrics for the current song",keywords:"lrclib lyrics",run:()=>setLyricsOpen(true)},
  {id:"theme",title:"Toggle light / dark theme",description:"Switch the application appearance",keywords:"appearance brightness",run:()=>setTheme(value=>value==="dark"?"light":"dark")},
  {id:"fullscreen",title:"Toggle fullscreen",description:"Enter or exit video fullscreen",keywords:"cinema video",shortcut:"F",run:()=>void enterFullscreen()},
  {id:"shuffle",title:"Toggle shuffle",description:"Enable or disable randomized playback",keywords:"random",run:()=>setShuffle(value=>!value)},
  {id:"repeat",title:"Toggle repeat",description:"Repeat the current queue",keywords:"loop",run:()=>setRepeat(value=>!value)},
  {id:"shortcuts",title:"Keyboard shortcuts",description:"Show the shortcut reference",keywords:"help keys",shortcut:"?",run:()=>setShortcutsOpen(true)},
 ];
 return <div className="app-shell redesigned-shell" data-theme={theme} data-density={density} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={event=>{if(event.target===event.currentTarget)setDragging(false);}} onDrop={event=>{event.preventDefault();setDragging(false);addFiles(Array.from(event.dataTransfer.files));}}>
  <header className="app-topbar">
   <div className="brand-lockup"><img className="brand-logo" src="./merci-player.webp" alt="" /><div><strong>Merci Player</strong><small>YOUR MEDIA SPACE</small></div></div><div className="topbar-divider"/>
   <div className="topbar-now"><span>{active?active.kind.toUpperCase()+" · NOW PLAYING":"PERSONAL MEDIA PLAYER"}</span><strong>{active?titleFor(active):"Ready when you are"}</strong></div>
   <div className="topbar-actions">
    <button className="topbar-icon" onClick={()=>setCommandOpen(true)} title="Command palette · Ctrl+K" aria-label="Open command palette"><Search size={18}/></button>
    <button className="topbar-icon" onClick={()=>setSidebar(value=>!value)} title={sidebar?"Collapse navigation":"Expand navigation"} aria-label="Toggle navigation"><PanelLeft size={18}/></button>
    <button className="topbar-icon theme-switch" onClick={()=>setTheme(value=>value==="dark"?"light":"dark")} title={theme==="dark"?"Switch to light theme":"Switch to dark theme"}>{theme==="dark"?"☼":"◐"}</button>
    <button className="topbar-secondary" onClick={()=>void scanFolder()} disabled={scanBusy}><FolderSearch size={16}/><span>Open folder</span></button>
    <button className="topbar-primary" onClick={()=>void openFiles()}><Plus size={16}/><span>Open media</span></button>
    <div className="topbar-more-wrap"><button className="topbar-icon" onClick={()=>setMenuOpen(value=>value==="main"?null:"main")} aria-label="More options"><MoreHorizontal size={19}/></button>
     {menuOpen==="main"&&<div className="app-menu-popover floating-panel" data-floating>
      <button onClick={()=>{void openFiles();setMenuOpen(null);}}><FolderOpen size={15}/> Open media <kbd>Ctrl+O</kbd></button><button onClick={()=>{void scanFolder();setMenuOpen(null);}}><FolderSearch size={15}/> Open folder</button>
      <button onClick={()=>{setStudioOpen(true);setMenuOpen(null);}}><Sparkles size={15}/> Media Studio</button><button onClick={()=>{setCommandOpen(true);setMenuOpen(null);}}><Search size={15}/> Command palette <kbd>Ctrl+K</kbd></button>
      <button onClick={()=>{toggleDrawer("queue");setMenuOpen(null);}}><ListMusic size={15}/> Playback queue</button><button onClick={()=>{toggleDrawer("playlists");setMenuOpen(null);}}><ListPlus size={15}/> Playlist manager</button><hr/>
      <button onClick={()=>{setEqOpen(true);setSettings(false);setInfoOpen(false);setMenuOpen(null);}}><SlidersHorizontal size={15}/> Audio equalizer</button><button onClick={()=>{setSettingsTab("playback");setSettings(true);setEqOpen(false);setInfoOpen(false);setMenuOpen(null);}}><Settings2 size={15}/> Player settings</button>
      <button onClick={()=>{setInfoOpen(true);setSettings(false);setEqOpen(false);setMenuOpen(null);}}><Info size={15}/> Media information</button><button onClick={()=>{setShortcutsOpen(true);setMenuOpen(null);}}><Keyboard size={15}/> Keyboard shortcuts <kbd>?</kbd></button><button onClick={()=>{void toggleAlwaysOnTop();setMenuOpen(null);}}><Pin size={15}/> {alwaysOnTop?"Disable":"Enable"} always on top</button>
     </div>}
    </div>
   </div>
  </header>
  <div className="app-layout">
   {sidebar&&<aside className="navigation-rail">
    <div className="rail-section-label">WORKSPACE</div>
    {([[ "player","Home",Home],[ "library","Library",Library],[ "recent","Recent",Clock3],[ "favorites","Favorites",Heart]] as const).map(([id,label,Icon])=><button key={id} className={view===id?"rail-link active":"rail-link"} onClick={()=>setView(id)}><Icon size={18}/><span>{label}</span>{id==="library"&&items.length>0?<small>{items.length}</small>:null}</button>)}
    <div className="rail-separator"/><div className="rail-section-label">YOUR MUSIC</div>
    <button className="rail-link" onClick={()=>setStudioOpen(true)}><Sparkles size={18}/><span>Media Studio</span></button>
    <button className="rail-link" onClick={()=>toggleDrawer("queue")}><ListMusic size={18}/><span>Queue</span>{items.length>0&&<small>{items.length}</small>}</button><button className="rail-link" onClick={()=>toggleDrawer("playlists")}><ListPlus size={18}/><span>Playlists</span>{playlists.length>0&&<small>{playlists.length}</small>}</button>
    <div className="rail-bottom"><button className="rail-link" onClick={()=>{setEqOpen(true);setSettings(false);setInfoOpen(false);}}><SlidersHorizontal size={18}/><span>Equalizer</span></button><button className="rail-link" onClick={()=>setShortcutsOpen(true)}><Keyboard size={18}/><span>Shortcuts</span></button>
     <div className="rail-version"><img className="brand-logo small" src="./merci-player.webp" alt="" /><span>MERCI PLAYER<strong>DESKTOP</strong></span></div>
    </div>
   </aside>}
   <main className="content-area">
    <section className={(view!=="player"?"player-page is-hidden":"player-page")+(active?" media-filled-page":"")+(active?.kind==="video"?" video-player":"")+(widePlayer?" wide-player":"")+(fullscreen?" video-only-fullscreen":"")+(active?.kind==="video"&&!controlsVisible&&playing?" hide-video-controls":"")} onMouseMove={revealControls}>
     <div className="screen-heading"><div className="screen-heading-copy"><span className="eyebrow">{active?active.kind.toUpperCase()+" PLAYER":"YOUR PERSONAL MEDIA SPACE"}</span><h1>{active?titleFor(active):"Your media, in focus."}</h1><p>{active?(active.info?.artist||active.info?.album||active.name):"A calmer place for everything you watch and listen to."}</p></div>
      <div className="screen-heading-actions">{active&&<button className={active.path&&favorites.includes(active.path)||favorites.includes(active.id)?"round-action selected":"round-action"} onClick={favorite} title="Toggle favorite"><Heart size={17}/></button>}{active&&active.kind!=="image"&&<button className="subtle-action" onClick={()=>setLyricsOpen(value=>!value)}><Subtitles size={16}/>{lyricsOpen?"Hide lyrics":"Lyrics"}</button>}{active&&<button className="subtle-action" onClick={()=>setInfoOpen(true)}><Info size={16}/><span>Details</span></button>}<button className="round-action" onClick={()=>toggleDrawer("queue")} title="Open queue"><ListMusic size={17}/></button></div>
     </div>
     {!active?<div className="welcome-layout"><div className="welcome-copy"><span className="eyebrow">MADE FOR YOUR MEDIA</span><h2>Press play.<br/><em>Settle in.</em></h2><p>Open a local file or scan a folder. Your library, playlists and playback history stay organised in one quiet workspace.</p><div className="welcome-actions"><button className="topbar-primary large" onClick={()=>void openFiles()}><FolderOpen size={17}/> Open media</button><button className="topbar-secondary large" onClick={()=>void scanFolder()}><FolderSearch size={17}/> Browse folder</button></div><div className="welcome-footnote"><span className="live-indicator"/> Local playback · No account required</div></div>
      <div className="welcome-composition"><div className="welcome-composition-card back"><div className="composition-ring"/></div><div className="welcome-composition-card front"><div className="composition-art"><AudioWaveform size={52}/></div><div className="composition-copy"><small>YOUR NEXT SESSION</small><strong>Music. Movies. Moments.</strong><span>All in one place.</span></div></div></div></div>
     :active.kind==="video"?<div className="cinema-stage" onMouseMove={revealControls} onDoubleClick={event=>{if(event.target===event.currentTarget||event.target===media.current)void enterFullscreen();}}>
      <div className="video-canvas">
       <div className="video-frame" data-aspect={aspect}>
        <video ref={attachMedia} key={active.id} src={active.url} preload="auto" className="cinema-video" style={mediaStyle} playsInline onClick={toggle} onLoadedData={captureVideoFrame}>
         {subtitleUrl&&<track key={subtitleUrl} kind="subtitles" src={subtitleUrl} label={subtitle?.name||"Subtitles"} default/>}
        </video>
       </div>
       {!playing&&!lyricsOpen&&<button className="cinema-center-play" onClick={toggle} title="Play video"><Play size={31} fill="currentColor"/></button>}
       {lyricsOpen&&renderLyricsStage(true)}
      </div>
      <div className="cinema-control-dock">
       <div className="cinema-title-row">
        <div><strong title={titleFor(active)}>{titleFor(active)}</strong><small>{active.info?.artist||active.name} · Local video</small></div>
        <div className="cinema-title-actions"><span>{stamp(position)} <i>/</i> {stamp(duration)}</span><button className="cinema-queue-button" onClick={()=>toggleDrawer("queue")} title="Open playback queue" aria-label={"Open playback queue, "+items.length+" items"}><ListMusic size={17}/><small>{items.length}</small></button></div>
       </div>
       <div className="cinema-timeline">
        <div className="cinema-range-wrap">
         {seekPreview&&<div className="cinema-seek-preview" style={{left:seekPreview.percent+"%"}}>{videoPreviewThumb&&<img src={videoPreviewThumb} alt="Frame preview"/>}<span>{stamp(seekPreview.time)}</span></div>}
         <input className="cinema-seek" aria-label="Seek through video" aria-valuetext={stamp(position)+" of "+stamp(duration)} type="range" min="0" max={duration||0} step=".05" value={Math.min(position,duration||0)} onChange={event=>seek(Number(event.target.value))} onPointerMove={previewSeek} onPointerLeave={()=>{setSeekPreview(null);setVideoPreviewThumb(null);previewTimeRef.current=null;}} onPointerDown={previewSeek} onPointerUp={()=>setSeekPreview(null)} style={{"--played":(duration?position/duration*100:0)+"%","--buffered":Math.max(buffered,duration?position/duration*100:0)+"%"} as React.CSSProperties}/>
        </div>
       </div>
       <div className="cinema-control-row">
        <div className="cinema-controls-left">
         <button className="cinema-control-button primary" onClick={toggle} title={playing?"Pause":"Play"} aria-label={playing?"Pause video":"Play video"}>{playing?<Pause size={20} fill="currentColor"/>:<Play size={20} fill="currentColor"/>}</button>
         <button className="cinema-control-button" onClick={()=>seek(Math.max(0,position-10))} title="Back 10 seconds" aria-label="Back 10 seconds"><Rewind size={18}/></button>
         <button className="cinema-control-button" onClick={()=>seek(Math.min(duration,position+10))} title="Forward 10 seconds" aria-label="Forward 10 seconds"><FastForward size={18}/></button>
         <div className="cinema-volume"><button className="cinema-control-button" onClick={()=>setMuted(value=>!value)} title="Mute" aria-label={muted?"Unmute":"Mute"}>{muted||volume===0?<VolumeX size={18}/>:<Volume2 size={18}/>}</button><input aria-label="Volume" type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={event=>{setVolume(Number(event.target.value));setMuted(false);}}/></div>
        </div>
        <div className="cinema-controls-right">
         <button className={lyricsOpen?"cinema-control-button selected":"cinema-control-button"} onClick={()=>{setLyricsOpen(value=>!value);setControlsVisible(true);}} title="Lyrics" aria-label="Toggle lyrics"><Music2 size={18}/></button>
         <button className={subtitleUrl&&captions?"cinema-control-button selected":"cinema-control-button"} onClick={()=>{if(!subtitleUrl)subs.current?.click();else setCaptions(value=>!value);}} title="Subtitles" aria-label="Toggle subtitles"><Subtitles size={18}/></button>
         <button className="cinema-control-button speed-button" onClick={()=>setRate(value=>value>=2?0.5:Math.round((value+0.25)*100)/100)} title="Playback speed">{rate}×</button>
         <button className={aspect!=="Default"?"cinema-control-button selected aspect-control":"cinema-control-button aspect-control"} onClick={cycleAspect} title="Aspect ratio · A" aria-label={"Cycle aspect ratio, currently "+aspect}><Ratio size={17}/><span>A · {aspect}</span></button>
         <button className={settings?"cinema-control-button selected":"cinema-control-button"} onClick={()=>{if(fullscreen){setMenuOpen(value=>value==="video-tools"?null:"video-tools");}else{setSettingsTab("playback");setSettings(value=>!value);setEqOpen(false);setInfoOpen(false);}}} title="Video settings" aria-label="Video settings"><Settings2 size={18}/></button>
         <button className={pipActive?"cinema-control-button selected":"cinema-control-button"} onClick={()=>void togglePip()} title="Picture in Picture" aria-label="Picture in Picture"><PictureInPicture2 size={18}/></button>
         <button className={widePlayer?"cinema-control-button selected":"cinema-control-button"} onClick={()=>setWidePlayer(value=>!value)} title="Theater layout"><RectangleHorizontal size={18}/></button>
         <button className="cinema-control-button" onClick={()=>void snapshot()} title="Take snapshot" aria-label="Take snapshot"><ImageIcon size={18}/></button>
         <button className="cinema-control-button" onClick={enterFullscreen} title={fullscreen?"Exit fullscreen":"Fullscreen"} aria-label={fullscreen?"Exit fullscreen":"Enter fullscreen"}>{fullscreen?<Minimize size={19}/>:<Maximize size={19}/>}</button>
         <button className="cinema-control-button" onClick={()=>setMenuOpen(value=>value==="video"?null:"video")} title="More video options" aria-label="More video options"><MoreHorizontal size={19}/></button>
        </div>
       </div>
       {menuOpen==="video"&&<div className="video-more-menu floating-panel" data-floating>
        <button onClick={()=>{cycleAspect();setMenuOpen(null);}}>Aspect ratio · {aspect} <kbd>A</kbd></button>
        <button onClick={()=>{cycleAB();setMenuOpen(null);}}>A–B loop · {loopA!==null?(loopB!==null?"Clear loop":"Set loop end"):"Set loop start"}</button>
        <button onClick={()=>{setLyricsOpen(true);setControlsVisible(true);setMenuOpen(null);}}>Open lyrics</button>
        <button onClick={()=>{setVideoBrightness(100);setVideoContrast(100);setVideoSaturation(100);setVideoRotation(0);setMenuOpen(null);}}>Reset picture adjustments</button>
       </div>}
       {menuOpen==="video-tools"&&fullscreen&&<div className="video-more-menu floating-panel fullscreen-video-tools" data-floating>
        <label>Aspect ratio<select value={aspect} onChange={event=>setAspect(event.target.value)}>{["Default","16:9","4:3","1:1","Fill"].map(value=><option key={value}>{value}</option>)}</select></label>
        <label>Playback speed<select value={rate} onChange={event=>setRate(Number(event.target.value))}>{[.5,.75,1,1.25,1.5,1.75,2].map(value=><option key={value} value={value}>{value}×</option>)}</select></label>
        <button onClick={()=>{setCaptions(value=>!value);setMenuOpen(null);}}>{captions?"Hide subtitles":"Show subtitles"}</button>
        <button onClick={()=>{setVideoBrightness(100);setVideoContrast(100);setVideoSaturation(100);setVideoRotation(0);setMenuOpen(null);}}>Reset picture</button>
       </div>}
      </div>
     </div>
:active.kind==="image"?<div className="image-stage"><img src={active.url} alt={active.name}/><div className="image-stage-toolbar"><button onClick={()=>step(-1)}><ChevronLeft size={18}/></button><span>{active.name}</span><button onClick={()=>step(1)}><ChevronRight size={18}/></button><button onClick={enterFullscreen}><Maximize size={17}/></button></div></div>
     :<><audio ref={attachMedia} key={active.id} src={active.url} preload="auto" className="audio-engine"/>{lyricsOpen?renderLyricsStage():<div className="audio-stage" style={{backgroundImage:itemArt(active)?"url("+JSON.stringify(itemArt(active))+")":undefined}}><div className="audio-player-card">
       <div className="audio-art-wrap">{itemArt(active)?<img className="audio-cover-art" src={itemArt(active)!} alt={active.info?.album||active.name}/>:<div className="audio-cover-placeholder"><AudioLines size={56}/></div>}<div className={playing?"audio-art-glow active":"audio-art-glow"}/></div>
       <div className="audio-info-column"><span className="eyebrow">NOW PLAYING</span><h2>{titleFor(active)}</h2><p>{active.info?.artist||lyricsIdentityFor(active).artist||"Unknown artist"}{active.info?.album?" · "+active.info.album:""}</p>
        <div className={"audio-visualizer live mode-"+visualizer}>{spectrum.map((height,index)=><i key={index} style={{height:(visualizer==="mirror"?Math.max(4,height*.68):visualizer==="wave"?Math.max(4,Math.abs(Math.sin(index*.72))*height):height)+"px"}}/>)}</div>
        <div className="audio-progress"><div className="audio-progress-head"><span>{stamp(position)}</span><span>{stamp(duration)}</span></div><input className="audio-seek" aria-label="Seek through audio" type="range" min="0" max={duration||0} step=".05" value={Math.min(position,duration||0)} onChange={event=>seek(Number(event.target.value))} style={{"--played":(duration?position/duration*100:0)+"%"} as React.CSSProperties}/></div>
        <div className="audio-control-row"><button className={shuffle?"audio-option active":"audio-option"} onClick={()=>setShuffle(value=>!value)} title="Shuffle"><Shuffle size={18}/></button><button className="audio-transport" onClick={()=>step(-1)} title="Previous"><SkipBack size={20} fill="currentColor"/></button><button className="audio-play-main" onClick={toggle} title={playing?"Pause":"Play"}>{playing?<Pause size={23} fill="currentColor"/>:<Play size={23} fill="currentColor"/>}</button><button className="audio-transport" onClick={()=>step(1)} title="Next"><SkipForward size={20} fill="currentColor"/></button><button className={repeat?"audio-option active":"audio-option"} onClick={()=>setRepeat(value=>!value)} title="Repeat"><Repeat2 size={18}/></button><span className="audio-control-spacer"/><button className="audio-option" onClick={()=>setEqOpen(true)} title="Equalizer"><SlidersHorizontal size={18}/></button><button className="audio-option" onClick={()=>setMuted(value=>!value)} title="Mute">{muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button><input className="audio-volume-range" aria-label="Volume" type="range" min="0" max="1" step=".01" value={muted?0:volume} onChange={event=>{setVolume(Number(event.target.value));setMuted(false);}}/></div>
       </div></div></div>}</>}
     {active&&<div className="player-footnote"><span>{active.kind.toUpperCase()} FILE</span><span>{active.path||active.name}</span><button onClick={()=>toggleDrawer("queue")}>View queue <ChevronRight size={14}/></button></div>}
    </section>

    <section className={view==="player"?"library-page is-hidden":"library-page"}>
     <div className="library-page-heading"><div><span className="eyebrow">YOUR COLLECTION</span><h1>{view==="library"?"Media library":view==="recent"?"Recently played":"Your favorites"}</h1><p>{filtered.length} {filtered.length===1?"item":"items"} in this view</p></div>
      <div className="library-page-actions"><label className="library-search"><Search size={17}/><input aria-label="Search media library" placeholder="Search your collection" value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button onClick={()=>setQuery("")} aria-label="Clear search"><X size={14}/></button>}</label><button className="topbar-secondary" onClick={()=>void scanFolder()} disabled={scanBusy}><FolderSearch size={16}/>Scan folder</button><button className="topbar-primary" onClick={()=>void openFiles()}><Plus size={16}/>Add media</button></div>
     </div>
     <div className="library-toolbar"><div className="library-filter-tabs">{(["all","audio","video","image"] as const).map(value=><button key={value} className={libraryFilter===value?"selected":""} onClick={()=>setLibraryFilter(value)}>{value==="all"?"All media":value[0].toUpperCase()+value.slice(1)}</button>)}</div><label className="library-sort">Sort by<select value={sortBy} onChange={event=>setSortBy(event.target.value as "added"|"name"|"recent")}><option value="added">Recently added</option><option value="recent">Recently played</option><option value="name">Name</option></select></label></div>
     {filtered.length?<div className="library-grid">{filtered.map(item=><article className={item.id===activeId?"library-card selected":"library-card"} key={item.id}><button className="library-card-open" onClick={()=>select(item.id)}><div className="library-card-art">{itemArt(item)?<img src={itemArt(item)!} alt="" loading="lazy" decoding="async"/>:item.kind==="video"?<FileVideo size={34}/>:item.kind==="image"?<FileImage size={34}/>:<AudioWaveform size={34}/>}<span>{item.kind.toUpperCase()}</span><i><Play size={18} fill="currentColor"/></i></div><strong title={titleFor(item)}>{titleFor(item)}</strong><small>{item.info?.artist||item.name}</small></button><button className="library-card-more" title="Add to playlist" onClick={()=>{setPendingPlaylistItemId(item.id);setDrawer("playlists");}}><ListPlus size={17}/></button></article>)}</div>
      :<div className="library-empty"><div><FolderOpen size={28}/></div><strong>{view==="recent"?"No recent media yet":view==="favorites"?"No favourites yet":"Your library is empty"}</strong><p>{view==="recent"?"Recently played files will appear here.":view==="favorites"?"Mark a track as a favourite to keep it close.":"Open media files or scan a folder to build your collection."}</p><div className="welcome-actions"><button className="topbar-primary" onClick={()=>void openFiles()}><Plus size={16}/>Open media</button><button className="topbar-secondary" onClick={()=>void scanFolder()}><FolderSearch size={16}/>Open folder</button></div></div>}
    </section>
    {view!=="player"&&active&&active.kind!=="image"&&<div className="mini-playback-dock"><div className="mini-art">{itemArt(active)?<img src={itemArt(active)!} alt=""/>:<Music2 size={17}/>}</div><div className="mini-track"><strong>{titleFor(active)}</strong><small>{active.info?.artist||active.kind.toUpperCase()}</small></div><button onClick={()=>step(-1)}><SkipBack size={17}/></button><button className="mini-play" onClick={toggle}>{playing?<Pause size={17}/>:<Play size={17}/>}</button><button onClick={()=>step(1)}><SkipForward size={17}/></button><span>{stamp(position)} / {stamp(duration)}</span><input aria-label="Seek current playback" type="range" min="0" max={duration||0} value={Math.min(position,duration||0)} onChange={event=>seek(Number(event.target.value))}/><button onClick={()=>setView("player")} title="Return to player"><Maximize size={16}/></button></div>}
   </main>
  </div>
  {eqOpen&&<div className="equalizer-popover floating-panel" data-floating><div className="eq-heading"><div><b>Audio equalizer</b><small>10-band tone control</small></div><label className="eq-switch"><input type="checkbox" checked={eqEnabled} onChange={event=>setEqEnabled(event.target.checked)}/> Enabled</label><button className="icon-button" onClick={()=>setEqOpen(false)}><X size={16}/></button></div><div className="eq-presets">{["Flat","Bass","Vocal","Treble","Rock","Pop","Classical","Jazz"].map(preset=><button key={preset} onClick={()=>setEqGains(preset==="Flat"?Array(10).fill(0):preset==="Bass"?[-2,3,5,3,1,-1,-2,-2,0,1]:preset==="Vocal"?[-2,-1,0,2,4,4,2,0,-1,-2]:preset==="Treble"?[-2,-2,-1,1,2,3,4,4,4,3]:preset==="Rock"?[4,3,1,-2,-3,0,2,4,4,3]:preset==="Pop"?[-1,2,4,3,0,-1,1,2,3,2]:preset==="Classical"?[3,2,1,0,-1,-1,0,1,2,3]:[3,2,0,-1,-1,1,2,2,3,2])}>{preset}</button>)}</div><div className="eq-bands">{EQ_FREQS.map((freq,index)=><label key={freq}><span>{eqGains[index]>0?"+":""}{eqGains[index]} dB</span><input aria-label={EQ_LABELS[index]+" Hz"} type="range" min="-12" max="12" step="1" value={eqGains[index]} onChange={event=>setEqGains(old=>old.map((value,i)=>index===i?Number(event.target.value):value))}/><small>{EQ_LABELS[index]}</small></label>)}</div><div className="eq-footer"><span>−12 dB</span><button onClick={()=>setEqGains(Array(10).fill(0))}>Reset</button><span>+12 dB</span></div></div>}
 {settings&&<div className="settings-popover floating-panel" data-floating>
   <div className="settings-heading"><div><b>{settingsTab==="about"?"About Merci Player":"Playback & subtitle settings"}</b><small>{settingsTab==="about"?"The people and purpose behind the player":"Fine-tune your listening and viewing experience"}</small></div><button onClick={()=>setSettings(false)} aria-label="Close settings"><X size={15}/></button></div>
   <div className="settings-tabs">
    <button className={settingsTab==="playback"?"active":""} onClick={()=>setSettingsTab("playback")}><SlidersHorizontal size={14}/> Playback</button>
    <button className={settingsTab==="about"?"active":""} onClick={()=>setSettingsTab("about")}><Info size={14}/> About</button>
   </div>
   {settingsTab==="playback"?<div className="settings-content"><label>Playback speed<select value={rate} onChange={event=>setRate(Number(event.target.value))}>{[.5,.75,1,1.25,1.5,1.75,2].map(value=><option key={value} value={value}>{value}×</option>)}</select></label><label>Aspect ratio<select value={aspect} onChange={event=>setAspect(event.target.value)}>{["Default","16:9","4:3","1:1","Fill"].map(value=><option key={value}>{value}</option>)}</select></label><div className="settings-row"><span>Subtitles</span><button onClick={()=>subs.current?.click()}><Subtitles size={15}/> Load subtitle</button></div><label>Subtitle delay <strong>{subtitleDelay>0?"+":""}{(subtitleDelay/1000).toFixed(1)} s</strong></label><input className="wide-range" type="range" min="-5000" max="5000" step="100" value={subtitleDelay} onChange={event=>setSubtitleDelay(Number(event.target.value))}/><div className="settings-row"><span>Subtitle size</span><strong>{subtitleSize}px</strong></div><input className="wide-range" type="range" min="16" max="48" value={subtitleSize} onChange={event=>setSubtitleSize(Number(event.target.value))}/><div className="settings-row"><span>Subtitle color</span><input type="color" value={subtitleColor} onChange={event=>setSubtitleColor(event.target.value)}/></div><label>Subtitle font<select value={subtitleFont} onChange={event=>setSubtitleFont(event.target.value)}>{["Arial","Segoe UI","Verdana","Tahoma","Georgia","Trebuchet MS"].map(font=><option key={font}>{font}</option>)}</select></label><div className="settings-row"><span>Background opacity</span><strong>{Math.round(subtitleBg*100)}%</strong></div><input className="wide-range" type="range" min="0" max="1" step=".05" value={subtitleBg} onChange={event=>setSubtitleBg(Number(event.target.value))}/><small>{subtitle?"Loaded: "+subtitle.name:"No external subtitle loaded. Merci Player automatically checks beside a video for matching SRT/VTT files."}</small><div className="settings-section-title">VIDEO PICTURE</div><label>Brightness <strong>{videoBrightness}%</strong></label><input className="wide-range" type="range" min="40" max="160" value={videoBrightness} onChange={event=>setVideoBrightness(Number(event.target.value))}/><label>Contrast <strong>{videoContrast}%</strong></label><input className="wide-range" type="range" min="40" max="160" value={videoContrast} onChange={event=>setVideoContrast(Number(event.target.value))}/><label>Color saturation <strong>{videoSaturation}%</strong></label><input className="wide-range" type="range" min="0" max="200" value={videoSaturation} onChange={event=>setVideoSaturation(Number(event.target.value))}/><div className="settings-row"><span>Rotation</span><div className="rotation-control"><button onClick={()=>setVideoRotation(value=>(value-90+360)%360)}><RotateCw size={14}/></button><strong>{videoRotation}°</strong><button onClick={()=>setVideoRotation(value=>(value+90)%360)}><RotateCw size={14}/></button></div></div><div className="settings-row"><span>Reset picture</span><button onClick={()=>{setVideoBrightness(100);setVideoContrast(100);setVideoSaturation(100);setVideoRotation(0);}}>Reset</button></div><div className="settings-section-title">AUDIO & POWER</div><div className="settings-row"><span>ReplayGain normalization</span><label className="eq-switch"><input type="checkbox" checked={replayGainEnabled} onChange={event=>setReplayGainEnabled(event.target.checked)}/> Enabled</label></div><small>Uses embedded ReplayGain tags when present; tracks without tags play at their normal level. No loudness scan or tag writing is performed.</small><label>Audio output<select value={outputDevice} onChange={event=>void setAudioOutput(event.target.value)}><option value="default">System default</option>{audioOutputs.filter(device=>device.deviceId!=="default").map((device,index)=><option value={device.deviceId} key={device.deviceId}>{device.label||"Audio device "+(index+1)}</option>)}</select></label><label>Sleep timer<select value={sleepMinutes} onChange={event=>setSleepMinutes(Number(event.target.value))}>{[0,5,10,15,30,45,60,90].map(value=><option key={value} value={value}>{value===0?"Off":value+" minutes"}</option>)}</select></label><div className="settings-row"><span>Always on top</span><button onClick={()=>void toggleAlwaysOnTop()}><Pin size={14}/>{alwaysOnTop?"On":"Off"}</button></div><div className="settings-row"><span>Default media player</span><button onClick={()=>void window.merci?.openDefaultAppsSettings()}><Settings2 size={14}/>Windows settings</button></div><small>Choose Merci Player under Windows Default apps. The installer also adds supported formats to Open with.</small></div>:<div className="about-view">
    <div className="about-brand"><img src="./merci-player.webp" alt="Merci Player logo"/><div><strong>Merci Player</strong><span>DESKTOP MEDIA PLAYER · VERSION 1.1.0</span></div></div>
    <h2>Made for the moments in between.</h2>
    <p>Merci Player is a personal desktop media player focused on a calm, cinematic experience for music, videos, lyrics and local media.</p>
    <div className="about-facts">
     <div><span>CREATED BY</span><strong>Nzabana Merci</strong></div>
     <div><span>FOCUS</span><strong>Software development · Media experiences</strong></div>
     <div><span>EDUCATION</span><strong>Giheke TSS · Software Development, 2026</strong></div>
     <div><span>CURRENT STUDIES</span><strong>RP Tumba College · IT</strong></div>
     <div><span>BASED IN</span><strong>Rwanda</strong></div>
    </div>
    <div className="about-links">
     <a href="https://github.com/nmcosta5" target="_blank" rel="noreferrer"><Github size={15}/> GitHub profile <ExternalLink size={12}/></a>
     <a href="https://github.com/nmcosta5/Media-Player" target="_blank" rel="noreferrer"><Disc3 size={15}/> Merci Player repository <ExternalLink size={12}/></a>
    </div>
    <p className="about-note">Built with React, TypeScript and Electron. Designed and maintained by its creator.</p>
   </div>}
  </div>}
 {infoOpen&&<div className="info-popover floating-panel" data-floating><div className="settings-heading"><div><b>Media information</b><small>Playback details and bookmarks</small></div><button className="icon-button" onClick={()=>setInfoOpen(false)}><X size={16}/></button></div>{active?<><div className="info-art">{itemArt(active)?<img src={itemArt(active)!} alt=""/>:<AudioLines size={28}/>}</div><div className="info-title">{titleFor(active)}</div><div className="info-grid"><span>Type</span><strong>{active.kind.toUpperCase()}</strong><span>Artist</span><strong>{active.info?.artist||"—"}</strong><span>Album</span><strong>{active.info?.album||"—"}</strong><span>Duration</span><strong>{stamp(duration)}</strong><span>Resolution</span><strong>{active.kind==="video"?(media.current as HTMLVideoElement|null)?.videoWidth+" × "+(media.current as HTMLVideoElement|null)?.videoHeight:"—"}</strong><span>Bitrate</span><strong>{active.info?.bitrate?Math.round(active.info.bitrate/1000)+" kbps":"—"}</strong><span>File</span><strong title={active.path||active.name}>{active.path||active.name}</strong></div><div className="info-bookmarks"><div className="settings-section-title">BOOKMARKS</div><div className="info-bookmark-head"><span>{(bookmarks[active.path??active.id]??[]).length} saved positions</span><button onClick={toggleBookmark}><BookmarkPlus size={14}/> Add current</button></div>{(bookmarks[active.path??active.id]??[]).map(time=><div className="bookmark-row" key={time}><button onClick={()=>seek(time)}>{stamp(time)}</button><button onClick={()=>{const key=active.path??active.id;const next={...bookmarks,[key]:(bookmarks[key]??[]).filter(value=>value!==time)};setBookmarks(next);try{localStorage.setItem("merci:bookmarks",JSON.stringify(next));}catch{}}}><X size={13}/></button></div>)}</div></>:<span>Open media to see technical details.</span>}</div>}
 {shortcutsOpen&&<div className="shortcuts-backdrop" onClick={()=>setShortcutsOpen(false)}><section className="shortcuts-dialog" data-floating onClick={event=>event.stopPropagation()}><header><div><span>MERCI PLAYER · QUICK REFERENCE</span><strong>Keyboard shortcuts</strong></div><button className="icon-button" onClick={()=>setShortcutsOpen(false)}><X size={17}/></button></header><div className="shortcut-list">{[["Space","Play / Pause"],["N","Next media"],["P","Previous media"],["M","Mute / Unmute"],["A","Cycle aspect ratio"],["F","Fullscreen"],["S","Stop"],["V","Subtitles on / off"],["R","Set A–B loop points"],["E","Pause / frame step"],["[ / ]","Decrease / increase speed"],["=","Reset speed to 1×"],["← / →","Seek 5 seconds"],["Shift + ← / →","Seek 10 seconds"],["Ctrl + ← / →","Seek 60 seconds"],["↑ / ↓","Volume"],["T","Show / hide queue"],["I","Media information"],["Ctrl + B","Bookmark current position"],["Ctrl + Shift + S","Take video snapshot"],["Ctrl + O","Open file"],["Ctrl + Shift + O","Open folder"],["Ctrl + K","Command palette"],["Ctrl + Alt + O","Open multiple files"],["Ctrl + L","Media library"],["Ctrl + Shift + P","Create playlist"],["?","Show this reference"]].map(([keys,label])=><div className="shortcut-item" key={keys}><kbd>{keys}</kbd><span>{label}</span></div>)}</div></section></div>}
 {drawer&&<aside className="right-drawer floating-panel" data-floating><div className="drawer-head"><div><span>{drawer==="queue"?"NOW PLAYING QUEUE":"YOUR COLLECTION"}</span><strong>{drawer==="queue"?"Playlist":"Playlists"}</strong></div><button className="icon-button" onClick={()=>setDrawer(null)}><X size={17}/></button></div>{drawer==="queue"?<><div className="drawer-toolbar"><span>{items.length} items</span><button onClick={()=>void openFiles()}><Plus size={14}/> Add media</button><button onClick={scanFolder}><FolderSearch size={14}/> Open folder</button></div><div className="drawer-list">{items.map((item,index)=><div className={item.id===activeId?"drawer-track current":"drawer-track"} key={item.id}><button className="drawer-track-main" onClick={()=>select(item.id)}><span className="drawer-index">{item.id===activeId?<AudioLines size={14}/>:String(index+1).padStart(2,"0")}</span><span className="drawer-art">{itemArt(item)?<img src={itemArt(item)!} alt="" loading="lazy" decoding="async"/>:<Music2 size={16}/>}</span><span className="drawer-track-text"><strong>{titleFor(item)}</strong><small>{item.info?.artist||item.kind.toUpperCase()}</small></span></button><div className="drawer-track-actions"><button title="Move up" onClick={()=>moveQueue(item.id,-1)}><ArrowUp size={13}/></button><button title="Move down" onClick={()=>moveQueue(item.id,1)}><ArrowDown size={13}/></button><button title="Remove from queue" onClick={()=>removeFromQueue(item.id)}><X size={14}/></button></div></div>)}</div><div className="drawer-foot"><button onClick={()=>createPlaylist(items.map(item=>item.path).filter((path):path is string=>!!path))}><Plus size={14}/> Save queue as playlist</button><button onClick={()=>{setItems([]);setActiveId(null);setPlaying(false);setPosition(0);setDuration(0);}}>Clear queue</button></div></>:<><div className="drawer-toolbar"><span>{playlists.length} saved playlists</span><button onClick={()=>createPlaylist(pendingPlaylistItemId?[items.find(item=>item.id===pendingPlaylistItemId)?.path||""]:active?.path?[active.path]:[])}><Plus size={14}/> New playlist</button></div><div className="drawer-list">{playlists.map(list=><div className="playlist-card" key={list.id}><div className="playlist-card-head"><div className="playlist-cover"><ListMusic size={20}/></div><div><strong>{list.name}</strong><small>{list.paths.length} saved files</small></div><button className="icon-button" title="Delete playlist" onClick={()=>persistPlaylists(playlists.filter(value=>value.id!==list.id))}><Trash2 size={14}/></button></div><div className="playlist-actions"><button onClick={()=>void playPlaylist(list)}><Play size={13}/> Play</button><button onClick={()=>{const selected=pendingPlaylistItemId?items.find(item=>item.id===pendingPlaylistItemId):active;if(selected)addItemToPlaylist(selected,list.id);else setError("Open media before adding it to a playlist.");}}><Plus size={13}/>{pendingPlaylistItemId?"Add selected":"Add current"}</button></div></div>)}{!playlists.length&&<div className="drawer-empty"><ListMusic size={28}/><strong>No playlists yet</strong><span>Create a playlist to keep your favorite media together.</span></div>}</div></>}</aside>}
  {error&&<div className="toast" role="alert" aria-live="assertive">{error}<button onClick={()=>setError("")}><X size={15}/></button></div>}
  {scanProgress&&<div className="status-toast" role="status" aria-live="polite" onClick={()=>setScanProgress("")}>{scanProgress}<button><X size={13}/></button></div>}
  {dragging&&<div className="drop-overlay"><FolderOpen size={42}/><strong>Drop your media here</strong><span>Audio · Video · Images</span></div>}
  {playlistComposerOpen&&<div className="playlist-composer-backdrop" onClick={()=>setPlaylistComposerOpen(false)}>
   <form className="playlist-composer" onSubmit={event=>{event.preventDefault();confirmCreatePlaylist();}} onClick={event=>event.stopPropagation()}>
    <div className="playlist-composer-icon"><ListMusic size={23}/></div>
    <span className="composer-kicker">YOUR COLLECTION</span>
    <h2>Create a playlist</h2>
    <p>Give your playlist a name and choose the tracks to include.</p>
    <label>Playlist name<input autoFocus maxLength={60} value={playlistNameDraft} onChange={event=>setPlaylistNameDraft(event.target.value)} placeholder="e.g. Late night listening"/></label>
    <div className="playlist-picker-heading"><strong>Choose tracks</strong><span>{new Set([...playlistDraftPaths,...items.filter(item=>playlistSelectedIds.includes(item.id)&&item.path).map(item=>item.path!)]).size} selected</span></div>
    <div className="playlist-picker-actions">
     <button type="button" onClick={()=>setPlaylistSelectedIds(items.filter(item=>item.path).map(item=>item.id))}>Select all</button>
     <button type="button" onClick={()=>setPlaylistSelectedIds([])}>Clear selection</button>
    </div>
    <div className="playlist-track-picker">
     {items.filter(item=>item.path).map(item=><label className="playlist-track-choice" key={item.id}>
      <input type="checkbox" checked={playlistSelectedIds.includes(item.id)} onChange={event=>setPlaylistSelectedIds(current=>event.target.checked?[...current,item.id]:current.filter(id=>id!==item.id))}/>
      <span className="playlist-track-art">{itemArt(item)?<img src={itemArt(item)!} alt=""/>:<Music2 size={15}/>}</span>
      <span className="playlist-track-name"><strong>{titleFor(item)}</strong><small>{item.info?.artist||item.kind.toUpperCase()}</small></span>
      <span className="playlist-track-kind">{item.kind}</span>
     </label>)}
     {!items.some(item=>item.path)&&<div className="playlist-picker-empty">Open media files first, then select them here.</div>}
    </div>
    <div className="composer-actions"><button type="button" className="secondary-button" onClick={()=>setPlaylistComposerOpen(false)}>Cancel</button><button type="submit" className="open-button"><Plus size={15}/> Create playlist</button></div>
   </form>
  </div>}
  <MediaStudio
   open={studioOpen}
   onClose={()=>setStudioOpen(false)}
   items={items}
   activeItemId={activeId}
   videoElement={active?.kind==="video"?(media.current as HTMLVideoElement|null):null}
   onPlayPaths={paths=>void playStudioPaths(paths)}
   onArtworkChange={(key,artwork)=>setItems(old=>old.map(item=>(item.path??item.id)===key?{...item,thumbnail:artwork,info:item.info?{...item.info,artwork}:item.info}:item))}
   onMetadataChange={key=>setItems(old=>old.map(item=>(item.path??item.id)===key?{...item}:item))}
   onDensityChange={setDensity}
   onVisualizerChange={setVisualizer}
   density={density}
   visualizer={visualizer}
  />
  <CommandPalette open={commandOpen} onClose={()=>setCommandOpen(false)} commands={paletteCommands}/>
  <LyricsSyncStudio open={lyricsEditorOpen} title={lyricsData?.trackName||lyricsIdentity?.title||"Untitled track"} artist={lyricsData?.artistName||lyricsIdentity?.artist||""} lines={lyricsLines} plainLyrics={lyricsData?.plainLyrics} position={position} getCurrentTime={()=>media.current?.currentTime??position} playing={playing} onSeek={seek} onTogglePlayback={toggle} onClose={()=>setLyricsEditorOpen(false)} onSave={(savedLines,lrc)=>{
    try{
      const store=JSON.parse(localStorage.getItem("merci:custom-lyrics")||"{}") as Record<string,{syncedLyrics?:string;plainLyrics?:string;trackName?:string;artistName?:string}>;
      store[lyricsSyncKey]={syncedLyrics:lrc,plainLyrics:savedLines.map(line=>line.text).join("\n"),trackName:lyricsIdentity?.title||"Untitled track",artistName:lyricsIdentity?.artist||""};
      localStorage.setItem("merci:custom-lyrics",JSON.stringify(store));
    }catch{setError("Custom lyrics could not be saved in this browser profile.");return;}
    setLyricsData(previous=>({...((previous||{status:"found"}) as LyricsPayload),status:"found",trackName:lyricsIdentity?.title||"Untitled track",artistName:lyricsIdentity?.artist||"",plainLyrics:savedLines.map(line=>line.text).join("\n"),syncedLyrics:lrc,source:"Your manual synchronisation"}));
    setLyricsMode("synced");
    setLyricsOffsets(previous=>{const next={...previous,[lyricsSyncKey]:0};try{localStorage.setItem("merci:lyrics-offsets",JSON.stringify(next));}catch{}return next;});
    setLyricsEditorOpen(false);
    setScanProgress("Your custom lyrics timing has been saved.");
  }}/>
   <input ref={picker} hidden type="file" multiple accept="audio/*,video/*,image/*,.mkv,.flac,.avi" onChange={event=>{addFiles(Array.from(event.target.files??[]));event.target.value="";}}/><input ref={element=>{folderInput.current=element;if(element)element.setAttribute("webkitdirectory","");}} hidden type="file" multiple onChange={event=>{addFiles(Array.from(event.target.files??[]));event.target.value="";}}/><input ref={subs} hidden type="file" accept=".srt,.vtt" onChange={event=>{void openSubtitle(event.target.files?.[0]);event.target.value="";}}/>
 <style>{`video::cue{font-family:${subtitleFont};color:${subtitleColor};font-size:${subtitleSize}px;background-color:rgba(0,0,0,${subtitleBg});text-shadow:0 1px 3px #000,1px 0 2px #000}`}</style>

 </div>;

}
