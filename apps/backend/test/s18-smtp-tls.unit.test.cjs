const { test }=require('node:test');const assert=require('node:assert/strict');
const tls=require('node:tls'),net=require('node:net');
const {spawn,execFileSync}=require('node:child_process');const {mkdtempSync,readFileSync,rmSync}=require('node:fs');const {tmpdir}=require('node:os');const {join,resolve}=require('node:path');
const {smtpText}=require('./smtp-message.cjs');

test('S18 SMTP validates implicit TLS and STARTTLS certificates, re-EHLOs after upgrade, and never authenticates to an untrusted peer',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'s18-smtp-tls-'));
 try {
  const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  const credentials={key:readFileSync(key),cert:readFileSync(cert)};
  for (const mode of ['implicit','starttls','untrusted']) {
   const messages=[],auth=[];let tlsEhlo=0;
   const handle=(socket,greet=true)=>{
    socket.on('error',()=>{});socket.setEncoding('utf8');if(greet)socket.write('220 tls-fixture ESMTP\r\n');let buffer='',data=false;
    const onData=chunk=>{buffer+=chunk;while(true){
     if(data){const i=buffer.indexOf('\r\n.\r\n');if(i<0)return;messages.push(buffer.slice(0,i));buffer=buffer.slice(i+5);data=false;socket.write('250 accepted\r\n');continue;}
     const i=buffer.indexOf('\r\n');if(i<0)return;const line=buffer.slice(0,i);buffer=buffer.slice(i+2);
     if(line.startsWith('EHLO ')){if(socket.encrypted)tlsEhlo++;socket.write(socket.encrypted?'250-fixture\r\n250 AUTH PLAIN\r\n':'250-fixture\r\n250 STARTTLS\r\n');}
     else if(line==='STARTTLS') {socket.removeListener('data',onData);socket.write('220 upgrade\r\n',()=>{const secure=new tls.TLSSocket(socket,{isServer:true,secureContext:tls.createSecureContext(credentials)});handle(secure,false);});return;}
     else if(line.startsWith('AUTH ')){auth.push({line,encrypted:socket.encrypted});socket.write('235 ok\r\n');}
     else if(line.startsWith('MAIL ')||line.startsWith('RCPT '))socket.write('250 ok\r\n');
     else if(line==='DATA'){data=true;socket.write('354 send\r\n');}
     else if(line==='QUIT')socket.end('221 bye\r\n');
    }};socket.on('data',onData);
   };
   const server=mode==='starttls'?net.createServer(handle):tls.createServer(credentials,handle);server.on('tlsClientError',()=>{});
   await new Promise(r=>server.listen(0,'127.0.0.1',r));
   try {
    const module=resolve(__dirname,'../dist/platform/smtp-email.js');
    const code=`const {SmtpEmailTransport}=require(${JSON.stringify(module)});const smtp={host:'127.0.0.1',port:${server.address().port},secure:${mode!=='starttls'},user:'synthetic',pass:'private-fixture',from:'mail@studio.example',heloDomain:'studio.example',timeoutMs:2000,allowInsecureLocal:false,logEvents:false};new SmtpEmailTransport({appEnv:'production',production:{smtp},dashboardOrigin:'https://studio.example'}).transport('ONBOARDING_VERIFICATION').send({to:'member@client.example',subject:'تأكيد',text:'مرحباً',url:'https://studio.example/verify-email#token=syntheticProof'}).then(()=>process.exit(0)).catch(()=>process.exit(1));`;
    const child=spawn(process.execPath,['-e',code],{env:{...process.env,...(mode==='untrusted'?{NODE_EXTRA_CA_CERTS:''}:{NODE_EXTRA_CA_CERTS:cert})},stdio:'ignore'});
    const exit=await new Promise(r=>child.on('exit',r));assert.equal(exit,mode==='untrusted'?1:0);
    if(mode==='untrusted'){assert.equal(auth.length,0);assert.equal(messages.length,0);}
    else{assert.equal(auth.length,1);assert.equal(auth[0].encrypted,true);assert.equal(tlsEhlo,1);assert.equal(messages.length,1);assert.match(smtpText(messages[0]),/مرحباً\n\nhttps:\/\/studio.example\/verify-email#token=syntheticProof/);}
   }finally{await new Promise(r=>server.close(r));}
  }
 } finally {rmSync(dir,{recursive:true,force:true});}
});
