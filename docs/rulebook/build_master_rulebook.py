"""Combine the original unchanged PDF pages and the approved, independently numbered additions."""
from pathlib import Path
from xml.sax.saxutils import escape
import re,sys,hashlib
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT,TA_CENTER
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate,Paragraph,Spacer,Table,TableStyle,KeepTogether
from reportlab.pdfgen import canvas
from pypdf import PdfReader,PdfWriter

original=Path(sys.argv[1]);destination=Path(sys.argv[2]);work=Path(sys.argv[3]);work.mkdir(parents=True,exist_ok=True)
source=Path(__file__).with_name('Century_Master_Rulebook_v1.1_Additional_Provisions.md')
font_dir=Path('/usr/share/fonts/truetype/dejavu')
for name,f in [('Body','DejaVuSans.ttf'),('BodyBold','DejaVuSans-Bold.ttf'),('Display','DejaVuSerif-Bold.ttf')]:
 pdfmetrics.registerFont(TTFont(name,str(font_dir/f)))
pdfmetrics.registerFontFamily('Body',normal='Body',bold='BodyBold',italic='Body',boldItalic='BodyBold')
navy=colors.HexColor('#14293E');teal=colors.HexColor('#286C70');ink=colors.HexColor('#253446');gray=colors.HexColor('#607080');line=colors.HexColor('#D4DDE2');pale=colors.HexColor('#F0F5F5')
W,H=A4;M=48;CW=W-2*M
styles={
 'section':ParagraphStyle('section',fontName='Display',fontSize=21,leading=27,textColor=navy,spaceAfter=14,keepWithNext=True),
 'sub':ParagraphStyle('sub',fontName='BodyBold',fontSize=12,leading=16,textColor=teal,spaceBefore=10,spaceAfter=5,keepWithNext=True),
 'body':ParagraphStyle('body',fontName='Body',fontSize=10.3,leading=15.2,textColor=ink,spaceAfter=7),
 'list':ParagraphStyle('list',fontName='Body',fontSize=10.3,leading=15.2,textColor=ink,leftIndent=15,firstLineIndent=-15,spaceAfter=5),
 'cell':ParagraphStyle('cell',fontName='Body',fontSize=9.3,leading=13,textColor=ink),
 'thead':ParagraphStyle('thead',fontName='BodyBold',fontSize=9.3,leading=13,textColor=colors.white),
 'kicker':ParagraphStyle('kicker',fontName='BodyBold',fontSize=10,leading=14,textColor=teal,spaceAfter=10),
}
def inline(s):
 s=escape(s.strip())
 return re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',s)
def paragraph(s,style='body'):return Paragraph(inline(s),styles[style])
def table(rows):
 cells=[[paragraph(c,'thead' if i==0 else 'cell') for c in row] for i,row in enumerate(rows)]
 n=len(rows[0]); widths=[CW*.58,CW*.42] if n==2 else [CW*.29,CW*.355,CW*.355]
 if rows[0][0]=='Day':widths=[CW*.27,CW*.29,CW*.44]
 if rows[0][0]=='Outgoing season':widths=[CW*.25,CW*.49,CW*.26]
 if rows[0][0]=='Division':widths=[CW*.22,CW*.39,CW*.39]
 t=Table(cells,colWidths=widths,repeatRows=1,hAlign='LEFT')
 t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),navy),('ROWBACKGROUNDS',(0,1),(-1,-1),[pale,colors.white]),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),8),('RIGHTPADDING',(0,0),(-1,-1),8),('TOPPADDING',(0,0),(-1,-1),7),('BOTTOMPADDING',(0,0),(-1,-1),7),('LINEBELOW',(0,-1),(-1,-1),.6,line)]))
 return t
def story(text):
 lines=text.splitlines();i=0;out=[]
 while i<len(lines):
  s=lines[i].strip()
  if not s:i+=1;continue
  if s.startswith('### '):out.append(paragraph(s[4:],'sub'));i+=1;continue
  if s.startswith('## '):out.append(paragraph(s[3:],'section'));i+=1;continue
  if s.startswith('|'):
   rows=[]
   while i<len(lines) and lines[i].strip().startswith('|'):
    vals=[x.strip() for x in lines[i].strip().strip('|').split('|')]
    if not all(re.fullmatch(r':?-+:?',v) for v in vals):rows.append(vals)
    i+=1
   out.extend([table(rows),Spacer(1,9)]);continue
  if re.match(r'^(\d+\. |\- )',s):out.append(paragraph(s,'list'));i+=1;continue
  out.append(paragraph(s));i+=1
 return out
def draw_running(c,doc,label,start):
 c.saveState();c.setStrokeColor(line);c.line(M,H-40,W-M,H-40)
 c.setFont('BodyBold',8);c.setFillColor(teal);c.drawString(M,H-29,'CENTURY LEAGUE  /  MASTER RULEBOOK 1.1')
 c.setFont('Body',8);c.setFillColor(gray);c.drawRightString(W-M,H-29,label)
 c.line(M,37,W-M,37);c.drawString(M,24,'Consolidated edition  •  28 November 2026');c.drawRightString(W-M,24,f'{start+doc.page-1}');c.restoreState()
def part(path,label,text,start):
 doc=SimpleDocTemplate(str(path),pagesize=A4,leftMargin=M,rightMargin=M,topMargin=55,bottomMargin=49,title='Century Master Rulebook v1.1')
 doc.build([paragraph(label,'kicker')]+story(text),onFirstPage=lambda c,d:draw_running(c,d,label,start),onLaterPages=lambda c,d:draw_running(c,d,label,start))
 return len(PdfReader(path).pages)
text=source.read_text()
bio,rest=text.split('# Book II — Additional Rules of the League',1);league,notes=rest.split('# Consolidation Notes — Non-Normative',1)
sections=re.split(r'(?=^## Section \d+ — )',league,flags=re.M)
sections=[s.strip() for s in sections if s.strip()]
base=PdfReader(original);assert len(base.pages)==15
cover=work/'cover.pdf';c=canvas.Canvas(str(cover),pagesize=A4)
c.setFillColor(navy);c.rect(0,0,W,H,fill=1,stroke=0);c.setStrokeColor(colors.HexColor('#325469'));c.setLineWidth(1.5)
c.ellipse(300,-115,W+260,420,stroke=1,fill=0);c.ellipse(330,-85,W+230,390,stroke=1,fill=0)
c.setFillColor(colors.HexColor('#6BC0BB'));c.rect(M,H-85,55,5,fill=1,stroke=0)
c.setFont('BodyBold',13);c.drawString(M,H-116,'CENTURY LEAGUE')
c.setFillColor(colors.white);c.setFont('Display',38);c.drawString(M,H-195,'Master');c.drawString(M,H-246,'Rulebook')
c.setFont('Body',18);c.drawString(M,H-295,'Consolidated edition 1.1')
c.setFillColor(colors.HexColor('#B9D8DA'));c.setFont('Body',12);c.drawString(M,H-334,'Rules of the Game  •  Rules of the League')
c.setStrokeColor(colors.HexColor('#B9D8DA'));c.line(M,H-357,W-M,H-357)
c.setFillColor(colors.white);c.setFont('Body',11)
for i,t in enumerate(['Original v1.0 text reproduced without alteration.','Approved regular-season provisions incorporated','as numbered additions to each book.']):c.drawString(M,H-389-i*22,t)
c.setFont('BodyBold',13);c.drawString(M,87,'28 November 2026');c.setFont('Body',10);c.drawString(M,65,'Prepared for the December regular-season release review');c.showPage();c.save()
# Physical PDF page numbering: cover 1, contents 2, original game 3-12, new game 13, original league follows.
entries=[('BOOK I • RULES OF THE GAME',3),('Sections 1–13 — original v1.0 text',3)]
am=work/'game-amendment.pdf';g=part(am,'BOOK I  /  APPROVED ADDITION',bio[bio.index('## Section 14'):],13)
entries.append(('Section 14 — Change of Ends',13));league_start=13+g
entries.extend([('BOOK II • RULES OF THE LEAGUE',league_start),('Sections 1–5 — original v1.0 text',league_start)])
next_page=league_start+5;files=[]
for s in sections:
 title=s.splitlines()[0][3:];num=re.search(r'Section (\d+)',title).group(1);p=work/f'league-{num}.pdf'
 entries.append((title,next_page));n=part(p,'BOOK II  /  ADDITIONAL LEAGUE RULES',s,next_page);files.append(p);next_page+=n
entries.append(('NON-NORMATIVE CONSOLIDATION NOTES',next_page))
# Keep the short source register together on one notes page.
for name in ('body','list'):
 styles[name].fontSize=10
 styles[name].leading=13.7
 styles[name].spaceAfter=4
np=work/'notes.pdf';n=part(np,'EDITORIAL NOTES  /  NON-NORMATIVE',notes,next_page)
toc=work/'contents.pdf';c=canvas.Canvas(str(toc),pagesize=A4);c.setFillColor(navy);c.setFont('Display',26);c.drawString(M,H-64,'Contents')
c.setFont('Body',10);c.setFillColor(gray);c.drawString(M,H-87,'References are physical PDF page numbers. The original pages retain their original labels.')
y=H-123
for title,page in entries:
 major=title.startswith(('BOOK','NON-NORMATIVE'))
 if major:y-=10
 c.setFont('BodyBold' if major else 'Body',10.5);c.setFillColor(teal if major else ink)
 c.drawString(M if major else M+10,y,title);c.drawRightString(W-M,y,str(page));y-=24
 if major:c.setStrokeColor(line);c.line(M,y+13,W-M,y+13)
c.setStrokeColor(line);c.line(M,66,W-M,66);c.setFont('Body',9);c.setFillColor(gray);c.drawString(M,48,'Edition 1.1 consolidates approved provisions. It does not activate any software or release gate.')
c.drawRightString(W-M,24,'2');c.showPage();c.save()
w=PdfWriter()
def append_file(f):w.append(str(f),import_outline=False)
append_file(cover);append_file(toc)
for i in range(10):w.add_page(base.pages[i])
append_file(am)
for i in range(10,15):w.add_page(base.pages[i])
for f in files:append_file(f)
append_file(np)
w.add_metadata({'/Title':'Century Master Rulebook v1.1 — Consolidated Edition','/Subject':'Rules of the Game and Rules of the League','/Author':'Century League','/Keywords':'Century League, rulebook, regular season, governance'})
w.add_outline_item('Cover',0);w.add_outline_item('Contents',1)
parent=None
for title,page in entries:
 if title.startswith('BOOK'):parent=w.add_outline_item(title,page-1)
 elif title.startswith('NON-NORMATIVE'):w.add_outline_item(title,page-1)
 else:w.add_outline_item(title,page-1,parent=parent)
with destination.open('wb') as f:w.write(f)
r=PdfReader(destination);assert len(r.pages)==next_page+n-1
for i in range(15):
 j=2+i if i<10 else league_start-1+i-10
 assert r.pages[j].extract_text()==base.pages[i].extract_text(),(i,j)
 assert r.pages[j].get_contents().get_data()==base.pages[i].get_contents().get_data(),(i,j,'content changed')
print('Pages:',len(r.pages),'Original 15 content streams and text verified unchanged.')
for title,pg in entries:print(pg,title)
print('SHA-256:',hashlib.sha256(destination.read_bytes()).hexdigest())
