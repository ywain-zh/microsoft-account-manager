import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SQLiteD1Database } from '../server/runtime/sqlite-d1.ts';
import { executeDian115Wheel, wheelLocalDate, type WheelDependencies } from '../server/runtime/dian115-wheel.ts';
import { parseMadreelWheelReply, type TelegramWorkerInput } from '../server/runtime/telegram-checkin.ts';

const SUMMARY = '🎡 转盘 20连抽完成（实际 20 次）\n中奖汇总：\n• +10 积分 ×3\n• +3 积分 ×4\n• +5 积分 ×10\n• 谢谢参与 ×3\n本次消耗：100 积分\n积分奖励：+92\n当前余额：<b>2913</b>\n今日已用：20/20';
function setup(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'madreel-wheel-'));
  const db = new SQLiteD1Database(join(dir, 'test.db'));
  for (const name of ['0026_dian115_checkin.sql','0027_dian115_password_auth.sql','0029_dian115_telegram.sql','0030_dian115_telegram_phone.sql','0031_dian115_wheel.sql']) db.raw.exec(readFileSync(join(process.cwd(),'migrations',name),'utf8'));
  db.raw.prepare("INSERT INTO dian115_checkin_accounts (label,cookie_data,telegram_user_id,wheel_enabled,points,last_status) VALUES ('test','','1234',1,2921,'success')").run();
  const calls: TelegramWorkerInput[] = [];
  let now = 1795917600;
  let reply = SUMMARY;
  let manual = false;
  let failBeforeSend = false;
  let failRecovery = false;
  const deps: WheelDependencies = {
    now: () => now,
    makeInput: async action => ({ action,apiId:12345,apiHash:'a'.repeat(32),session:'fake-session',expectedUserId:'1234' }),
    onWorkerError: async () => {},
    worker: async (input,event) => {
      calls.push(input);
      if(input.action==='reconcile'&&failRecovery)return {ok:false,code:'network',sent:false,message:'read failed'};
      if(input.action==='wheel_history') return {ok:true,wheelHistory:manual?[{command:'/zp 20',messageId:509,baselineId:508,startedAt:now,messages:[{id:510,text:reply}]}]:[]};
      if(input.action==='command') {
        if(failBeforeSend) return {ok:false,code:'network',sent:false,message:'temporary network failure'};
        await event?.({event:'ready',baselineId:6});
        await event?.({event:'sent',messageId:7});
      }
      return {ok:true,messages:reply?[{id:8,text:reply}]:[]};
    }
  };
  const ctx = {id:1,enabled:true,userId:'1234'};
  t.after(()=>{db.close();assert.ok(dir.startsWith(join(tmpdir(),'madreel-wheel-')));rmSync(dir,{recursive:true,force:true});});
  return {db,deps,ctx,calls,setReply:(v:string)=>reply=v,setManual:()=>manual=true,setNetwork:(v:boolean)=>failBeforeSend=v,setRecoveryFailure:()=>failRecovery=true,nextDay:()=>now+=86400,date:()=>wheelLocalDate(now)};
}
test('wheel parser separates spending, prizes and net change',()=>{
  const r=parseMadreelWheelReply(SUMMARY,'2026-11-29');
  assert.equal(r.success,true);assert.equal(r.cost,100);assert.equal(r.reward,92);assert.equal(r.net,-8);assert.equal(r.points,2913);assert.equal(r.draws,20);assert.equal(r.used,20);
  assert.equal(parseMadreelWheelReply('转盘处理中','2026-11-29').status,'unknown');
  assert.equal(parseMadreelWheelReply('今日转盘次数已用完','2026-11-29').status,'skipped');
});
test('wheel dispatch is durable and happens only once each day',async t=>{
  const f=setup(t);const result=await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(result?.net,-8);
  await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(f.calls.filter(x=>x.action==='command').length,1);
  assert.equal(f.calls.find(x=>x.action==='command')?.command,'/zp 20');
  const row=f.db.raw.prepare('SELECT * FROM dian115_wheel_attempts').get() as any;
  assert.equal(row.state,'confirmed');assert.equal(row.message_id,7);
  const account=f.db.raw.prepare('SELECT points,last_status FROM dian115_checkin_accounts').get() as any;
  assert.equal(account.points,2913);assert.equal(account.last_status,'success');
  f.nextDay();await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(f.calls.filter(x=>x.action==='command').length,2);
});
test('manual wheel 20 is imported without another paid request',async t=>{
  const f=setup(t);f.setManual();const result=await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(result?.success,true);assert.equal(result?.net,-8);
  assert.equal(f.calls.filter(x=>x.action==='command').length,0);
  const row=f.db.raw.prepare('SELECT state,source,message_id FROM dian115_wheel_attempts').get() as any;
  assert.equal(row.state,'confirmed');assert.equal(row.source,'manual');assert.equal(row.message_id,509);
});

test('an older manual wheel balance cannot overwrite a newer confirmed sign balance',async t=>{
  const f=setup(t);f.setManual();
  f.db.raw.prepare('UPDATE dian115_checkin_accounts SET points=2945,balance_updated_at=? WHERE id=1').run(1795917600);
  f.db.raw.prepare("INSERT INTO dian115_telegram_attempts (account_id,local_date,command,telegram_user_id,state,started_at,message_id) VALUES (1,?,'/lqd','1234','confirmed',?,600)").run(f.date(),1795917600);
  await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal((f.db.raw.prepare('SELECT points FROM dian115_checkin_accounts').get() as any).points,2945);
  assert.equal(f.calls.filter(x=>x.action==='command').length,0);
});
test('unknown wheel results only reconcile and never replay',async t=>{
  const f=setup(t);f.setReply('处理中');const first=await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(first?.status,'unknown');assert.equal(first?.retryable,false);
  assert.equal((f.db.raw.prepare('SELECT wheel_enabled FROM dian115_checkin_accounts').get() as any).wheel_enabled,0);
  f.ctx.enabled=false;f.setReply(SUMMARY);
  assert.equal((await executeDian115Wheel(f.db,f.ctx,f.deps))?.success,true);
  assert.equal(f.calls.filter(x=>x.action==='command').length,1);
  assert.ok(f.calls.some(x=>x.action==='reconcile'));
});
test('recovery without a dispatch never initiates a wheel',async t=>{
  const f=setup(t);const result=await executeDian115Wheel(f.db,f.ctx,f.deps,true);
  assert.equal(result?.success,false);assert.equal(result?.retryable,true);assert.deepEqual(f.calls,[]);
});

test('a failed read cannot mark an originally dispatched wheel as unsent or complete',async t=>{
  const f=setup(t);f.setReply('处理中');await executeDian115Wheel(f.db,f.ctx,f.deps);f.setRecoveryFailure();
  const result=await executeDian115Wheel(f.db,f.ctx,f.deps,true);
  assert.equal(result?.status,'unknown');assert.equal(result?.retryable,false);
  assert.equal((f.db.raw.prepare('SELECT state FROM dian115_wheel_attempts').get() as any).state,'unknown');
  assert.equal(f.calls.filter(x=>x.action==='command').length,1);
});
test('only definite pre-send failures can retry automatically',async t=>{
  const f=setup(t);f.setNetwork(true);const result=await executeDian115Wheel(f.db,f.ctx,f.deps);
  assert.equal(result?.retryable,true);
  assert.equal((f.db.raw.prepare('SELECT state FROM dian115_wheel_attempts').get() as any).state,'not_sent');
  f.setNetwork(false);assert.equal((await executeDian115Wheel(f.db,f.ctx,f.deps))?.success,true);
});
