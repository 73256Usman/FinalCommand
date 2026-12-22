import MarkdownIt from 'markdown-it'
import hl from 'highlight.js/lib/common'
import purify from 'dompurify'
import {createElement, PanelLeft, SquarePen, Search, Settings2, Settings, ChevronDown, ChevronRight, ArrowUp, ArrowDown, FileText, Plus, Paperclip, Copy, Check, RotateCcw, Square, X, BookOpen, CircleHelp, Cpu, Ellipsis, Brain, Bolt, Zap, Pin, PinOff, Pencil, Trash2, Download, HardDrive, MessageSquareDashed, SlidersHorizontal, Folder, Power, Moon, Sun, ShieldCheck, MessagesSquare, Gauge, RefreshCw, Command, NotebookPen, ScrollText, CircleAlert, Menu, ListFilter, Library, Archive, CornerDownLeft, GitBranch, ChevronUp, ScanText, Monitor, Clock, FlaskConical, TextSearch} from 'lucide'
const icons={PanelLeft,SquarePen,Search,Settings2,Settings,ChevronDown,ChevronRight,ArrowUp,ArrowDown,FileText,Plus,Paperclip,Copy,Check,RotateCcw,Square,X,BookOpen,CircleHelp,Cpu,Ellipsis,Brain,Bolt,Zap,Pin,PinOff,Pencil,Trash2,Download,HardDrive,MessageSquareDashed,SlidersHorizontal,Folder,Power,Moon,Sun,ShieldCheck,MessagesSquare,Gauge,RefreshCw,Command,NotebookPen,ScrollText,CircleAlert,Menu,ListFilter,Library,Archive,CornerDownLeft,GitBranch,ChevronUp,ScanText,Monitor,Clock,FlaskConical,TextSearch}
window.icon=(name,size=17)=>createElement(icons[name],{width:size,height:size,'stroke-width':1.8,'aria-hidden':'true'}).outerHTML
const md=new MarkdownIt({html:false,linkify:false,highlight:(str,lang)=>lang && hl.getLanguage(lang)?hl.highlight(str,{language:lang,ignoreIllegals:true}).value:''})
md.disable(['image','link','autolink'])
window.markdown=s=>purify.sanitize(md.render(s),{ALLOWED_TAGS:['p','br','em','strong','code','pre','ul','ol','li','h1','h2','h3','h4','h5','h6','hr','blockquote','table','thead','tbody','tr','th','td','span','s'],ALLOWED_ATTR:['class','start']})
