const API_KEY='peerjs';
const PEER_SERVER='0.peerjs.com';
const PEER_VERSION='1.5.5';
const ICE_SERVERS=[{urls:'stun:stun.l.google.com:19302'}];

/** Code-only room setup via PeerJS Cloud signaling; game data stays on RTCDataChannel. */
export class PeerNetwork{
  constructor({onHostMessage,onGuestMessage,onPeerChange,onGuestOpen,onGuestClose,onSignalError,onSignalStatus}={}){
    Object.assign(this,{onHostMessage,onGuestMessage,onPeerChange,onGuestOpen,onGuestClose,onSignalError,onSignalStatus});
    this.peers=new Map();this.hostSocket=null;this.guestSocket=null;this.guestPc=null;this.guestChannel=null;this.guestId='';this.roomCode='';this.token='';this.isHost=false;this.closed=false;this.heartbeat=null;this.pending=[];this.connectTimeout=null;
  }
  async startHost(roomCode){
    this.close();this.closed=false;this.isHost=true;this.roomCode=roomCode;this.token=this.#token();
    const socket=this.#openSocket(roomCode,this.token);this.hostSocket=socket;
    await this.#waitOpen(socket);
    return true;
  }
  async joinRoom(roomCode){
    this.close();this.closed=false;this.isHost=false;this.roomCode=roomCode;
    this.onSignalStatus?.('Finding room...');const id=await this.#getId();this.guestId=id;
    const socket=this.#openSocket(id,this.#token());this.guestSocket=socket;
    this.onSignalStatus?.('Contacting host...');await this.#waitOpen(socket);
    const pc=this.#makePc();this.guestPc=pc;
    const connectionId=`dc_${this.#token()}`;
    const channel=pc.createDataChannel('imposter',{ordered:true});this.guestChannel=channel;this.#guestChannel(channel);
    pc.onicecandidate=e=>{if(e.candidate)this.#signal(socket,{type:'CANDIDATE',dst:roomCode,payload:{candidate:e.candidate,type:'data',connectionId}})};
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='connected'){clearTimeout(this.connectTimeout)}else if(['failed','closed'].includes(pc.connectionState)&&this.guestChannel?.readyState!=='open'){clearTimeout(this.connectTimeout);this.onGuestClose?.();this.onSignalError?.('Peer link failed. Try again on another network.')}};
    const offer=await pc.createOffer();await pc.setLocalDescription(offer);
    const sdp=pc.localDescription?.toJSON?.()||{type:pc.localDescription.type,sdp:pc.localDescription.sdp};
    this.onSignalStatus?.('Calling host...');this.connectTimeout=setTimeout(()=>{if(this.guestChannel?.readyState!=='open'){this.resetGuest();this.onGuestClose?.();this.onSignalError?.('Connection timed out. Check the room code and internet.')}},25000);
    this.#signal(socket,{type:'OFFER',dst:roomCode,payload:{sdp,type:'data',connectionId,label:'imposter',reliable:true,serialization:'json'}});
    return true;
  }
  #token(){return crypto.randomUUID?.().replaceAll('-','')||Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')}
  async #getId(){const url=`https://${PEER_SERVER}/peerjs/id?key=${API_KEY}&ts=${Date.now()}&version=${PEER_VERSION}`;const response=await fetch(url);if(!response.ok)throw new Error('Could not reach room service.');const id=(await response.text()).trim();if(!/^[A-Za-z0-9_-]{3,128}$/.test(id))throw new Error('Room service gave a bad ID.');return id}
  #openSocket(id,token){
    const socket=new WebSocket(`wss://${PEER_SERVER}/peerjs?key=${API_KEY}&id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}&version=${PEER_VERSION}`);
    socket.onmessage=e=>{let msg;try{msg=JSON.parse(e.data)}catch{return}this.#onSignal(socket,msg)};
    socket.onclose=()=>{if(this.closed)return;this.#stopHeartbeat();if(this.isHost){this.onSignalError?.('Room link lost.');this.close()}else if(!this.guestChannel||this.guestChannel.readyState!=='open'){this.onSignalError?.('Room code not found.');this.onGuestClose?.()}};
    socket.onerror=()=>{if(!this.closed)this.onSignalError?.('Room service error.')};
    return socket;
  }
  #waitOpen(socket){return new Promise((resolve,reject)=>{let timer=setTimeout(()=>{cleanup();reject(new Error('Room service took too long.'))},10000);const cleanup=()=>{clearTimeout(timer);socket.removeEventListener('message',onMessage);socket.removeEventListener('close',onClose)};const onMessage=e=>{let m;try{m=JSON.parse(e.data)}catch{return}if(m.type==='OPEN'){cleanup();this.#startHeartbeat(socket);resolve()}else if(['ID-TAKEN','INVALID-KEY','ERROR'].includes(m.type)){cleanup();reject(new Error(m.type==='ID-TAKEN'?'That room code is taken. Try again.':'Room service is unavailable.'))}};const onClose=()=>{cleanup();reject(new Error('Could not connect to room service.'))};socket.addEventListener('message',onMessage);socket.addEventListener('close',onClose)})}
  #startHeartbeat(socket){this.#stopHeartbeat();this.heartbeat=setInterval(()=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'HEARTBEAT'}))},5000)}
  #stopHeartbeat(){clearInterval(this.heartbeat);this.heartbeat=null}
  #signal(socket,msg){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(msg))}
  #makePc(){return new RTCPeerConnection({iceServers:ICE_SERVERS})}
  async #onSignal(socket,msg){
    if(msg.type==='OPEN')return;
    if(msg.type==='ID-TAKEN'){this.onSignalError?.('That room code is taken. Try again.');return}
    if(msg.type==='EXPIRE'){this.onGuestClose?.();this.onSignalError?.('Room code not found.');return}
    if(msg.type==='ERROR'||msg.type==='INVALID-KEY'){this.onSignalError?.('Room service error.');return}
    if(this.isHost){if(msg.type==='OFFER')return this.#hostOffer(msg);if(msg.type==='CANDIDATE')return this.#hostCandidate(msg);return}
    if(msg.type==='ANSWER'&&this.guestPc){this.onSignalStatus?.('Host found. Making link...');try{await this.guestPc.setRemoteDescription(msg.payload.sdp);for(const c of this.pending.splice(0))await this.guestPc.addIceCandidate(c)}catch{this.resetGuest();this.onGuestClose?.();this.onSignalError?.('Could not join this room.')}return}
    if(msg.type==='CANDIDATE'&&this.guestPc){const candidate=msg.payload?.candidate;if(!candidate)return;if(!this.guestPc.remoteDescription)this.pending.push(candidate);else try{await this.guestPc.addIceCandidate(candidate)}catch{}}
  }
  async #hostOffer(msg){
    const guestId=msg.src,payload=msg.payload;if(!guestId||!payload?.sdp||this.peers.has(guestId))return;
    if(this.peers.size>=9){this.#signal(this.hostSocket,{type:'REJECT',dst:guestId,payload:{}});return}
    const pc=this.#makePc(),item={id:guestId,pc,channel:null,state:'connecting',pending:this.pending.filter(c=>c.src===guestId).map(c=>c.candidate)};this.pending=this.pending.filter(c=>c.src!==guestId);this.peers.set(guestId,item);this.onPeerChange?.(this.peers);
    pc.ondatachannel=e=>{item.channel=e.channel;this.#hostChannel(item)};
    pc.onicecandidate=e=>{if(e.candidate)this.#signal(this.hostSocket,{type:'CANDIDATE',dst:guestId,payload:{candidate:e.candidate,type:'data',connectionId:payload.connectionId}})};
    pc.onconnectionstatechange=()=>{item.state=pc.connectionState;this.onPeerChange?.(this.peers);if(['failed','closed'].includes(pc.connectionState))this.closePeer(guestId)};
    try{await pc.setRemoteDescription(payload.sdp);for(const c of item.pending.splice(0))await pc.addIceCandidate(c);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);const sdp=pc.localDescription?.toJSON?.()||{type:pc.localDescription.type,sdp:pc.localDescription.sdp};this.#signal(this.hostSocket,{type:'ANSWER',dst:guestId,payload:{sdp,type:'data',connectionId:payload.connectionId}})}catch{this.onSignalError?.('Peer link failed.');this.closePeer(guestId)}
  }
  async #hostCandidate(msg){const item=this.peers.get(msg.src),candidate=msg.payload?.candidate;if(!candidate)return;if(!item){this.pending.push({src:msg.src,candidate});return}if(!item.pc.remoteDescription)item.pending.push(candidate);else try{await item.pc.addIceCandidate(candidate)}catch{}}
  #hostChannel(item){const ch=item.channel;ch.onopen=()=>{item.state='connected';this.onPeerChange?.(this.peers)};ch.onclose=()=>{item.state='closed';this.onPeerChange?.(this.peers)};ch.onmessage=e=>{let data;try{data=JSON.parse(e.data)}catch{return}this.onHostMessage?.(item.id,data)}}
  #guestChannel(ch){ch.onopen=()=>{clearTimeout(this.connectTimeout);this.onGuestOpen?.()};ch.onclose=()=>this.onGuestClose?.();ch.onmessage=e=>{let data;try{data=JSON.parse(e.data)}catch{return}this.onGuestMessage?.(data)}}
  sendTo(id,msg){const ch=this.peers.get(id)?.channel;if(ch?.readyState==='open')ch.send(JSON.stringify(msg))}
  broadcast(msg){for(const [id,item] of this.peers)if(item.channel?.readyState==='open')this.sendTo(id,msg)}
  sendGuest(msg){if(this.guestChannel?.readyState==='open'){this.guestChannel.send(JSON.stringify(msg));return true}return false}
  closePeer(id){const item=this.peers.get(id);if(!item)return;this.peers.delete(id);if(item.channel){item.channel.onopen=null;item.channel.onmessage=null;item.channel.onclose=null;item.channel.close()}if(item.pc){item.pc.onicecandidate=null;item.pc.ondatachannel=null;item.pc.onconnectionstatechange=null;item.pc.close()}this.onPeerChange?.(this.peers)}
  resetGuest(){clearTimeout(this.connectTimeout);this.connectTimeout=null;const channel=this.guestChannel,pc=this.guestPc;this.guestChannel=null;this.guestPc=null;this.pending=[];if(channel){channel.onopen=null;channel.onmessage=null;channel.onclose=null;channel.close()}if(pc){pc.onicecandidate=null;pc.onconnectionstatechange=null;pc.close()}}
  close(){this.closed=true;this.#stopHeartbeat();for(const id of [...this.peers.keys()])this.closePeer(id);this.resetGuest();for(const socket of [this.hostSocket,this.guestSocket]){if(socket&&socket.readyState<2)socket.close()}this.hostSocket=null;this.guestSocket=null;this.peers.clear()}
}
