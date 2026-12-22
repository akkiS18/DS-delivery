"""Compose group balance of every compiled method: walks all code paths and reports where two paths meet (or a method returns) with different open groups.
Such a method crashes the app when it runs. Usage: python scripts/check-compose-groups.py apps/admin-android/app/build/tmp/kotlin-classes/release"""
import subprocess,sys,re,glob,os
J=r'C:\Program Files\Android\Android Studio\jbr\bin\javap.exe'
root=sys.argv[1]; files=glob.glob(root+'/**/*.class',recursive=True)
out=''
for i in range(0,len(files),150): out+=subprocess.run([J,'-p','-c',*files[i:i+150]],capture_output=True,text=True,encoding='utf-8',errors='replace').stdout
START={'startRestartGroup':'R','startReplaceableGroup':'G','startReplaceGroup':'G','startMovableGroup':'M','startNode':'N','startReusableNode':'N','startReusableGroup':'U','startDefaults':'D'}
END={'endRestartGroup':'R','endReplaceableGroup':'G','endReplaceGroup':'G','endMovableGroup':'M','endNode':'N','endReusableGroup':'U','endDefaults':'D'}
ins=re.compile(r'^\s+(\d+): (\w+)\s*(.*)$'); n=0; bad=[]
def check(name,code,sw):
    idx={c[0]:k for k,c in enumerate(code)}; seen={}; work=[(0,())]
    while work:
        k,st=work.pop()
        while k<len(code):
            off,op,arg=code[k]
            if k in seen:
                if seen[k]!=st: return f'{name} @{off}: {"".join(seen[k])} / {"".join(st)}'
                break
            seen[k]=st
            m=re.search(r'androidx/compose/runtime/Composer\.(\w+):',arg)
            if m:
                f=m[1]
                if f in START: st=st+(START[f],)
                elif f in END:
                    if not st or st[-1]!=END[f]: return f'{name} @{off}: {f} on {"".join(st) or "nothing"}'
                    st=st[:-1]
            if op in('goto','goto_w'): k=idx[int(arg.split()[0])]; continue
            if op.startswith('if'): work.append((idx[int(arg.split()[0])],st))
            if op in('tableswitch','lookupswitch'):
                for t in sw.get(off,[]): work.append((idx[t],st))
                break
            if op.endswith('return') or op=='athrow':
                if op!='athrow' and st: return f'{name} @{off}: returns with {"".join(st)} open'
                break
            k+=1
cls='';name='';code=[];sw={};cur=None
def flush():
    global n
    if code and any('runtime/Composer.' in c[2] for c in code):
        n+=1; r=check(cls+'.'+name,code,sw)
        if r: bad.append(r)
for l in out.splitlines():
    m=re.match(r'^(?:\w+ )*(?:class|interface) ([\w.$]+)',l)
    if m: flush(); code,sw=[],{}; cls=m[1].split('.')[-1]; continue
    if re.match(r'^  \S.*\);?|^  static \{',l) and not ins.match(l): flush(); code,sw=[],{}; name=re.sub(r'\(.*','',l).split()[-1] if '(' in l else l; continue
    m=ins.match(l)
    if m and cur is None:
        code.append((int(m[1]),m[2],m[3])); 
        if m[2] in('tableswitch','lookupswitch'): cur=int(m[1]); sw[cur]=[]
        continue
    if cur is not None:
        m=re.match(r'^\s+(-?\d+|default): (\d+)\s*$',l)
        if m: sw[cur].append(int(m[2]))
        elif l.strip()=='}': cur=None
flush()
print(f'{len(files)} classes, {n} composable methods, {len(bad)} unbalanced'); print('\n'.join(bad))
sys.exit(1 if bad or not n else 0)
