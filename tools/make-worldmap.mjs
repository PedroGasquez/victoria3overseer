// Makes src/map/world1836.json: the countries of 1836 (approximate), joined from today's states and
// provinces in Natural Earth (public domain). Only main territories: no colonies, no subjects.
// Not part of the build. To run it again, in an empty folder:
//   npm i topojson-server topojson-client topojson-simplify
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
//   copy this file there and run: node make-worldmap.mjs   → map.json
import {readFileSync,writeFileSync} from "fs";import {topology} from "topojson-server";import {presimplify,simplify,filter,filterWeight} from "topojson-simplify";import {merge,mesh,feature} from "topojson-client";
const c=(p,s)=>s.split(" ").map(x=>p+"-"+x);
// [whole countries], [regions], [regions left out]
const D={
Argentina:[["ARG"],[],c("AR","U R Z V Q P H L")],
Austria:[["AUT","CZE","SVK","HUN","SVN","HRV"],[...c("RS","01 02 03 04 05 06 07"),...c("RO","SM AR BH TM CS MM CJ BN SJ HD CV BV SB MS HR AB SV"),...c("UA","21 77 26 46 61"),...c("PL","MA PK"),"@Lombardia","@Veneto","@Trentino-Alto Adige","@Friuli-Venezia Giulia"],[]],
Belgium:[["BEL"],[],[]],Brazil:[["BRA"],[],["BR-AC"]],Chile:[["CHL"],[],c("CL","AP TA AN AI MA AR")],
Denmark:[["DNK","ISL"],["DE-SH"],[]],
Egypt:[["EGY","SYR","LBN","ISR","PSX","JOR"],["GR-M",...c("SD","NO NR KH KA GZ SI NB NW KN RS GD"),...c("SA","02 03 07")],[]],
Ethiopia:[[],c("ET","AM TI"),[]],
France:[["FRA"],[],c("FR","GF MQ GP RE YT 73 74 06")],
"Great Britain":[["GBR","IRL","IMN"],[],[]],
"Great Qing":[["CHN","MNG","TWN","HKG","MAC"],c("RU","AMU PRI YEV TY"),["CN-XZ"]],
Greece:[[],c("GR","H A1 J G L"),[]],Japan:[["JPN"],[],["JP-47"]],
Mexico:[["MEX"],c("US","CA NV UT AZ NM"),[]],Netherlands:[["NLD"],[],c("NL","BQ1 BQ2 BQ3")],
"Ottoman Empire":[["TUR","BGR","BIH","ALB","MKD","KOS","CYP","CYN","IRQ"],["RO-CT","RO-TL","GE-AJ",...c("GR","A B C D E K 69")],[]],
Persia:[["IRN"],[],[]],Portugal:[["PRT"],[],[]],
Prussia:[[],[...c("DE","BB BE ST NW RP SL"),...c("PL","DS OP SL LB WP PM ZP WN KP"),"RU-KGD","LT-KL"],[]],
Russia:[["RUS","FIN","EST","LVA","LTU","BLR","UKR","MDA","GEO","ARM","AZE"],c("PL","MZ LD SK LU PD"),["RU-SAK"]],
"Sardinia-Piedmont":[["MCO"],["@Piemonte","@Liguria","@Sardegna","@Valle d'Aosta","FR-73","FR-74","FR-06"],[]],
Siam:[["THA","LAO"],[],[]],Spain:[["ESP"],[],[]],Sweden:[["SWE"],[],[]],
"United States":[["USA"],[],c("US","AK HI WA OR ID TX CA NV UT AZ NM")]};
const reg={},adm={},out=new Set;const used=new Set;
for(const[k,[a,r,x]]of Object.entries(D)){a.forEach(v=>adm[v]=k);r.forEach(v=>reg[v]=k);x.forEach(v=>out.add(v))}
const W=2000,rad=Math.PI/180,my=p=>1.25*Math.log(Math.tan(Math.PI/4+.4*p*rad));const T=my(80),k=W/(2*Math.PI);
let sh=0;const pr=([l,p])=>[((l+sh+169)/360)*W,(T-my(Math.max(-58,Math.min(83.5,p))))*k];
const g=JSON.parse(readFileSync("ne_10m_admin_1_states_provinces.geojson"));const walk=a=>{if(typeof a[0]=="number")return pr(a);if(typeof a[0][0]=="number")sh=Math.max(...a.map(q=>q[0]))<-168.5?360:0;return a.map(walk)};
const fs=[];for(const f of g.features){const p=f.properties;if(!f.geometry||p.adm0_a3=="ATA")continue;const i=p.iso_3166_2;
 const own=reg[i]??(p.adm0_a3=="ITA"&&reg["@"+p.region])??0;[i,"@"+p.region,p.adm0_a3].forEach(x=>used.add(x));
 fs.push({type:"Feature",properties:{c:own||(out.has(i)?"":adm[p.adm0_a3])||"",a:p.adm0_a3},geometry:{type:f.geometry.type,coordinates:walk(f.geometry.coordinates)}})}
for(const x of [...Object.keys(reg),...Object.keys(adm),...out])if(!used.has(x))console.log("UNMATCHED",x);
let t=topology({r:{type:"FeatureCollection",features:fs}},2e5);
{const G0=t.objects.r.geometries,fe=[...Object.keys(D),""].map(k=>({type:"Feature",properties:{c:k},geometry:merge(t,G0.filter(x=>x.properties.c==k))}));t=topology({r:{type:"FeatureCollection",features:fe}})}
const w=+process.argv[2]||.5;t=simplify(presimplify(t),w);t=filter(t,filterWeight(t,w*3));
const G=t.objects.r.geometries,n=x=>+x.toFixed(1);
const ring=r=>{let s="",px,py,q=0;for(const[x,y]of r.slice(0,-1)){const X=n(x),Y=n(y);if(!q){s="M"+X+" "+Y;q=1}else if(X!=px||Y!=py){const a=n(X-px),b=n(Y-py);s+=(q==1?"l":a<0?"":" ")+a+(b<0?"":" ")+b;q++}px=X;py=Y}return q>2?s+"z":""};
const path=m=>m.coordinates.flat().map(ring).join("");
const area=r=>{let a=0;for(let i=0;i<r.length-1;i++)a+=r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1];return Math.abs(a/2)};
const map={};for(const k of Object.keys(D)){const m=merge(t,G.filter(x=>x.properties.c==k));const all=m.coordinates.sort((a,b)=>area(b[0])-area(a[0])),r=all[0][0];
 const b=[1e9,1e9,-1e9,-1e9];for(const[x,y]of r){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y)}
 // label: inside point farthest from the edges
 let best=[0,0,-1];const ins=(x,y)=>{let c=0;for(let i=0,j=r.length-1;i<r.length;j=i++)if(r[i][1]>y!=r[j][1]>y&&x<(r[j][0]-r[i][0])*(y-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c^=1;return c};
 for(let i=1;i<40;i++)for(let j=1;j<40;j++){const x=b[0]+(b[2]-b[0])*i/40,y=b[1]+(b[3]-b[1])*j/40;if(!ins(x,y))continue;let d=1e9;for(const p of r)d=Math.min(d,Math.hypot((p[0]-x)/1.6,p[1]-y));if(d>best[2])best=[x,y,d]}
 map[k]={d:path(m),x:n(best[0]),y:n(best[1]),r:n(best[2]),n:all.length}}
const rest=path(merge(t,G.filter(x=>!x.properties.c)));
const H=Math.round((T-my(-56))*k);const o={w:W,h:H,rest,c:map};writeFileSync("map.json",JSON.stringify(o));
console.log(W,H,"rest",rest.length,"all",JSON.stringify(o).length);console.log(Object.entries(map).map(([k,v])=>k+" "+v.d.length+" r"+v.r).join(" | "));
