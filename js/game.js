import {chooseWord} from './words.js';
let recentWord='';
const nameOk=s=>String(s||'').trim().replace(/[<>]/g,'').slice(0,18);
export class GameManager{
  constructor({network,onUpdate,onNotice}){Object.assign(this,{network,onUpdate,onNotice});this.host=false;this.reset()}
  reset(){this.phase='lobby';this.players=[];this.selfId=null;this.roomCode='';this.options=null;this.role=null;this.word='';this.imposterId=null;this.order=[];this.turn=0;this.clues={};this.votes={};this.voteRound=1;this.tieTargets=null;this.timer=0;this.timeExpired=false;this.round=0;this.results=null;this.revealVotes={};this.lastTally={};this.previousWord=recentWord;this.localName=''}
  createHost({name,limit,category,clueTimer,voteTimer,roomCode}){this.reset();this.host=true;this.localName=nameOk(name);this.selfId='host';this.roomCode=roomCode;this.options={limit:Number(limit),category,clueTimer:Number(clueTimer),voteTimer:Number(voteTimer)};this.players=[{id:'host',name:this.localName,host:true,connected:true,score:0}];this.#emit()}
  createGuest(name){this.reset();this.host=false;this.localName=nameOk(name);this.phase='connecting';this.#emit()}
  onHostMessage(peerId,msg){if(!msg)return;if(msg.type==='hello'){const existing=this.players.find(p=>p.id===peerId);if(existing){this.network.sendTo(peerId,{type:'welcome',id:peerId,name:existing.name,roomCode:this.roomCode,options:this.options,players:this.#publicPlayers()});return}if(this.phase!=='lobby'||this.players.length>=this.options.limit){this.network.sendTo(peerId,{type:'rejected',reason:this.phase!=='lobby'?'Game started.':'Room is full.'});this.network.closePeer(peerId);return}const name=nameOk(msg.name);if(!name){this.network.sendTo(peerId,{type:'rejected',reason:'Pick a name.'});this.network.closePeer(peerId);return}const p={id:peerId,name,host:false,connected:true,score:0};this.players.push(p);this.network.sendTo(peerId,{type:'welcome',id:peerId,name,roomCode:this.roomCode,options:this.options,players:this.#publicPlayers()});this.#broadcastState();this.onNotice?.(`${name} joined!`);return}
    const player=this.players.find(p=>p.id===peerId&&p.connected);if(!player)return;
    if(msg.type==='clue')this.#submitClue(peerId,msg.text);
    if(msg.type==='vote')this.#submitVote(peerId,msg.target);
    if(msg.type==='guess')this.#submitGuess(peerId,msg.text);
  }
  onGuestMessage(msg){if(!msg)return;
    if(msg.type==='welcome'){this.selfId=msg.id;this.roomCode=msg.roomCode;this.options=msg.options;this.players=msg.players;this.phase='lobby';this.#emit();return}
    if(msg.type==='rejected'){this.phase='rejected';this.rejection=msg.reason;this.#emit();return}
    if(msg.type==='state'){Object.assign(this,msg.state);this.#emit();return}
    if(msg.type==='role'){this.role=msg.role;this.#emit();return}
    if(msg.type==='result'){this.results=msg.results;this.phase='results';this.#emit();return}
    if(msg.type==='reset'){this.phase='lobby';this.role=null;this.results=null;this.#emit()}
  }
  peerConnectionChanged(peers){if(!this.host)return;let changed=false;for(const player of [...this.players]){if(player.host)continue;const peer=peers.get(player.id);const connected=!!peer&&!['disconnected','failed','closed'].includes(peer.state);if(player.connected!==connected){player.connected=connected;changed=true;if(!connected&&this.phase!=='lobby'){this.#abortForDisconnect(player.name);return}}}if(changed){this.players=this.players.filter(p=>p.host||p.connected);this.#broadcastState()}}
  start(){if(!this.host||this.phase!=='lobby')return false;const active=this.players.filter(p=>p.connected);if(active.length<3||active.length>this.options.limit)return false;this.players=active;this.round++;const picked=chooseWord(this.options.category,this.previousWord);this.word=picked.word;this.previousWord=picked.word;recentWord=picked.word;this.imposterId=this.players[Math.floor(Math.random()*this.players.length)].id;this.order=this.players.map(p=>p.id);for(let i=this.order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[this.order[i],this.order[j]]=[this.order[j],this.order[i]]}this.turn=0;this.clues={};this.votes={};this.voteRound=1;this.tieTargets=null;this.timer=0;this.timeExpired=false;this.phase='role';for(const p of this.players){const role=p.id===this.imposterId?{type:'imposter'}:{type:'civilian',word:this.word};if(p.id===this.selfId)this.role=role;else this.network.sendTo(p.id,{type:'role',role})}this.#broadcastState();return true}
  revealRole(show){this.roleVisible=show;this.#emit()}
  sendClue(text){const clean=String(text||'').trim().slice(0,80);if(!clean)return false;if(this.host)return this.#submitClue(this.selfId,clean);return this.network.sendGuest({type:'clue',text:clean})}
  sendVote(target){if(this.host)return this.#submitVote(this.selfId,target);return this.network.sendGuest({type:'vote',target})}
  sendGuess(text){if(this.host)return this.#submitGuess(this.selfId,text);return this.network.sendGuest({type:'guess',text:String(text||'').trim().slice(0,60)})}
  continueToClues(){if(!this.host||this.phase!=='role')return;this.phase='clues';this.timer=this.options.clueTimer;this.#broadcastState()}
  #submitClue(id,text){if(this.phase!=='clues'||this.order[this.turn]!==id||this.clues[id])return false;const clean=String(text||'').trim().replace(/[<>]/g,'').slice(0,80);if(!clean)return false;this.clues[id]=clean;this.turn++;if(this.turn>=this.order.length){this.phase='clueReveal';this.timer=0}else this.timer=this.options.clueTimer;this.#broadcastState();return true}
  #submitVote(id,target){if(this.phase!=='voting'||this.votes[id])return false;const exists=this.players.some(p=>p.id===target&&p.connected);if(!exists||target===id)return false;if(this.tieTargets&&!this.tieTargets.includes(target))return false;this.votes[id]=target;if(Object.keys(this.votes).length>=this.players.filter(p=>p.connected).length)this.#resolveVotes();else this.#broadcastState();return true}
  #resolveVotes(){const tally={};Object.values(this.votes).forEach(id=>tally[id]=(tally[id]||0)+1);this.revealVotes={...this.votes};this.lastTally=tally;const max=Math.max(0,...Object.values(tally));const leaders=Object.keys(tally).filter(id=>tally[id]===max&&max>0);if(leaders.length!==1){this.tieTargets=leaders.length?leaders:this.players.map(p=>p.id);this.voteRound++;this.votes={};this.phase='tie';this.timer=0;this.#broadcastState();return}
    const caught=leaders[0]===this.imposterId;this.votedOut=leaders[0];if(caught){this.phase='guess';this.timer=this.options.voteTimer;this.#broadcastState()}else this.#finish('imposter',tally)
  }
  beginRevote(){if(!this.host||this.phase!=='tie')return;this.phase='voting';this.timer=this.options.voteTimer;this.timeExpired=false;this.votes={};this.#broadcastState()}
  #submitGuess(id,text){if(this.phase!=='guess'||id!==this.imposterId)return false;const guess=String(text||'').trim().toLocaleLowerCase();if(!guess)return false;this.#finish(guess===this.word.toLocaleLowerCase()?'imposter':'players',this.#tally());return true}
  tick(){if(!this.host||this.timer<=0)return;this.timer--;if(this.timer!==0)return;if(this.phase==='clues'){const current=this.order[this.turn];if(current){this.clues[current]='—';this.turn++;if(this.turn>=this.order.length){this.phase='clueReveal';this.timer=0}else this.timer=this.options.clueTimer}}else if(this.phase==='voting'){this.timeExpired=true}else if(this.phase==='guess'){this.#finish('players',this.#tally());return}this.#broadcastState()}
  beginVoting(){if(!this.host||this.phase!=='clueReveal')return;this.phase='voting';this.timer=this.options.voteTimer;this.timeExpired=false;this.votes={};this.#broadcastState()}
  #tally(){const tally={};Object.values(this.votes).forEach(id=>tally[id]=(tally[id]||0)+1);return tally}
  #finish(winner,tally){this.phase='results';for(const p of this.players)if((winner==='players'&&p.id!==this.imposterId)||(winner==='imposter'&&p.id===this.imposterId))p.score++;this.results={winner,imposterId:this.imposterId,imposterName:this.players.find(p=>p.id===this.imposterId)?.name,word:this.word,votes:this.votes,tally,players:this.#publicPlayers(),round:this.round};this.#broadcast({type:'result',results:this.results});this.#broadcastState()}
  playAgain(){if(!this.host||this.phase!=='results')return;this.phase='lobby';this.role=null;this.results=null;this.imposterId=null;this.word='';this.clues={};this.votes={};this.order=[];this.#broadcast({type:'reset'});this.#broadcastState()}
  #abortForDisconnect(name){this.phase='lobby';this.role=null;this.imposterId=null;this.word='';this.players=this.players.filter(p=>p.connected);this.#broadcast({type:'reset'});this.#broadcastState();this.onNotice?.(`${name} left. Back to lobby.`)}
  #publicPlayers(){return this.players.map(({id,name,host,connected,score})=>({id,name,host,connected,score}))}
  #publicState(){const revealed=['tie','guess','results'].includes(this.phase);return {phase:this.phase,players:this.#publicPlayers(),selfId:this.selfId,roomCode:this.roomCode,options:this.options,order:this.order,turn:this.turn,clues:this.phase==='clueReveal'||this.phase==='voting'||revealed?this.clues:{},votes:revealed?this.revealVotes:{},tally:revealed?this.lastTally:{},votingSubmitted:this.phase==='voting'?Object.keys(this.votes):[],timeExpired:this.timeExpired,voteRound:this.voteRound,tieTargets:this.tieTargets,timer:this.timer,round:this.round,votedOut:this.votedOut,results:this.host?this.results:undefined}}
  #broadcastState(){const state=this.#publicState();this.#broadcast({type:'state',state});this.#emit()}
  #broadcast(msg){this.network.broadcast(msg)}
  #emit(){this.onUpdate?.(this)}
}
