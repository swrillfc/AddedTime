const pdfmake=require('pdfmake'),fs=require('fs');const L='/usr/share/fonts/truetype/liberation/LiberationSans-';
pdfmake.addFonts({Sans:{normal:L+'Regular.ttf',bold:L+'Bold.ttf',italics:L+'Italic.ttf',bolditalics:L+'BoldItalic.ttf'}});
const G='#55585f';
const lines={hLineWidth:(i,n)=>i===0||i===n.table.body.length?0:i===1?1:.5,vLineWidth:()=>0,hLineColor:i=>i===1?'#000':'#c9ccd1',paddingLeft:i=>i?6:0,paddingRight:()=>6,paddingTop:()=>3,paddingBottom:()=>2};
const h=t=>({text:t,bold:true,fontSize:12,margin:[0,12,0,3],headlineLevel:1});
const table=(widths,head,rows)=>({table:{headerRows:1,dontBreakRows:true,keepWithHeaderRows:1,widths,body:[head.map(t=>({text:t,color:G,fontSize:9})),...rows]},layout:lines});
const fact=(k,v)=>[{text:k,color:G},v];
const facts=rows=>({table:{widths:[68,'*'],body:rows.map(r=>fact(...r))},layout:{defaultBorder:false,hLineWidth:()=>0,vLineWidth:()=>0,paddingLeft:()=>0,paddingRight:()=>6,paddingTop:()=>2,paddingBottom:()=>2}});
function doc(v){const fix=v==='1.1';const date=fix?'September 14, 2026':'September 12, 2026';
return{pageSize:'LETTER',pageMargins:[54,44,54,50],defaultStyle:{font:'Sans',fontSize:10,lineHeight:1.15},
info:{title:'Match Report: Lakeside United vs. Ridgeview FC, September 12, 2026',author:'Alex Sample'},
footer:(p,n)=>({margin:[54,14,54,0],fontSize:8.5,color:G,columns:[{text:`Prepared by Alex Sample (Referee), ${date}. Version ${v}`},{text:`Page ${p} of ${n}`,alignment:'right',width:80}]}),
pageBreakBefore:(n,q)=>n.headlineLevel===1&&(q.getFollowingNodesOnPage?q.getFollowingNodesOnPage():q.followingNodesOnPage||[]).length===0,
content:[
{columns:[{text:'Match Report',bold:true,fontSize:20},{text:fix?'Final, version 1.1\nReplaces version 1.0':'Final, version 1.0',alignment:'right',margin:[0,6,0,0]}]},
{text:'Piedmont Youth League, U16 Boys, game 20418',color:G,margin:[0,1,0,12]},
{table:{widths:['*',60,'*'],body:[[{text:'Lakeside United',bold:true,fontSize:15,alignment:'right'},{text:'2 : 1',bold:true,fontSize:18,alignment:'center',margin:[0,-2,0,0]},{text:'Ridgeview FC',bold:true,fontSize:15}],[{text:'Home',color:G,alignment:'right'},{text:'Half time 1 : 0',fontSize:8.5,color:G,alignment:'center',noWrap:true},{text:'Away',color:G}]]},layout:{hLineWidth:i=>i===1?0:1,vLineWidth:()=>0,paddingTop:i=>i?0:9,paddingBottom:i=>i?9:0}},
{columnGap:20,margin:[0,10,0,0],columns:[facts([['Date','September 12, 2026'],['Kickoff','2:30 PM'],['Venue','Example Park, Field 3'],['Surface','Grass']]),facts([['Status','Completed'],['Length','Two 40 minute halves'],['Weather','Clear, 81°F'],['Field','Good, slightly firm']])]},
h('Officials'),table([130,'*',150],['Role','Name','Email'],[['Referee','Alex Sample','alex@example.com'],['Assistant Referee 1','Jordan Example','jordan@example.com'],['Assistant Referee 2','Casey Placeholder','casey@example.com']]),
h('Goals'),table([50,110,'*',100],['Minute','Team','Player','Type'],[['23','Lakeside United','#9 Sam Fictional','Open play'],['58','Ridgeview FC','#11 Drew Invented','Penalty'],['74','Lakeside United','#14 Riley Madeup','Free kick']]),
h('Cautions and send-offs'),table([44,88,'*',38,190],['Minute','Team','Player','Card','Reason'],[['38','Ridgeview FC','#7 Morgan Pretend','Yellow','UB: Unsporting behaviour'],['40+2','Lakeside United','#4 Taylor Notreal','Yellow',fix?'FRD: Failure to respect the required distance':'D: Delaying the restart of play'],['67','Ridgeview FC','#7 Morgan Pretend','Yellow','DT: Dissent by word or action'],['67','Ridgeview FC','#7 Morgan Pretend',{text:'Red',bold:true},'2CT: Second caution in the same match']]),
h('Send-off report: Ridgeview FC #7 Morgan Pretend, minute 67'),
{text:'Second caution. In the 38th minute the player was cautioned for a reckless tackle near the halfway line. In the 67th minute, after a throw-in was awarded to Lakeside United, the player threw the ball down and shouted at Assistant Referee 1 that the decision was wrong. I showed the second yellow card and then the red card. The player left the field and the technical area without further incident. Play restarted with the throw-in.'},
h('Injuries and incidents'),{text:'None reported.'},
h('Comments'),{text:'Both teams checked in on time with player passes. No issues with spectators.'},
...(fix?[h('Changes in version 1.1'),table([120,'*','*'],['Item','Version 1.0','Version 1.1'],[['Caution, Lakeside United #4, minute 40+2','D: Delaying the restart of play','FRD: Failure to respect the required distance']]),{text:'Reason: I recorded the wrong code on the card.',margin:[0,6,0,0]}]:[])]}}
(async()=>{for(const v of ['1.0','1.1'])fs.writeFileSync(`Match Report 2026-09-12 Lakeside United vs Ridgeview FC v${v}.pdf`,await pdfmake.createPdf(doc(v)).getBuffer())})();
