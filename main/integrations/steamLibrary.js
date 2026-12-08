const profileId = /^7656119\d{10}$/;
function parseProfile(value) {
  if (typeof value !== "string" || value.length > 256) throw Error("Perfil Steam inválido.");
  const text = value.trim();
  if (profileId.test(text)) return {id:text};
  const match = /^https:\/\/steamcommunity\.com\/(profiles|id)\/([a-z\d_-]+)\/?$/i.exec(text);
  if (match?.[1] === "profiles" && profileId.test(match[2])) return {id:match[2]};
  if (match?.[1] === "id" && match[2].length <= 64) return {vanity:match[2]};
  throw Error("Informe um SteamID64 ou um link de perfil da Comunidade Steam.");
}
function sanitize(text) {return String(text).replace(/([?&]key=)[^&#\s]*/gi,"$1[oculta]");}
async function request(method,key,params,signal) {
  const url = new URL("https://api.steampowered.com/"+method+"/v1/");
  url.search = new URLSearchParams({...params,key,format:"json"});
  const timeout = AbortSignal.timeout(15000);
  let response;
  try { response = await fetch(url,{signal:signal ? AbortSignal.any([signal,timeout]) : timeout,redirect:"error"}); }
  catch { signal?.throwIfAborted(); throw Error("Não foi possível conectar à Steam. Confira a conexão."); }
  if ([401,403].includes(response.status)) throw Error("A Steam recusou a chave. Confira a chave de API e as permissões do perfil.");
  if (response.status === 429) throw Error("A Steam limitou as consultas. Tente novamente mais tarde.");
  if (!response.ok) throw Error("Serviço da Steam indisponível ("+response.status+").");
  try {return (await response.json()).response;} catch {throw Error("Resposta inválida da Steam.");}
}
async function owned(key,profile,signal) {
  const parsed = parseProfile(profile);
  let id = parsed.id;
  if (!id) {
    const result = await request("ISteamUser/ResolveVanityURL",key,{vanityurl:parsed.vanity},signal);
    if (result?.success !== 1 || !profileId.test(result.steamid)) throw Error("Perfil personalizado não encontrado.");
    id = result.steamid;
  }
  const result = await request("IPlayerService/GetOwnedGames",key,{steamid:id,include_appinfo:"1",include_played_free_games:"1"},signal);
  if (!Array.isArray(result?.games) || !result.games.length) throw Error("A Steam não retornou jogos. Em Editar perfil → Configurações de privacidade, deixe Meu perfil e Detalhes do jogo públicos durante a sincronização.");
  return result.games.filter(g => Number.isSafeInteger(g?.appid) && g.appid>0 && typeof g.name === "string" && g.name.trim()).map(g => ({
    source:"Steam",steamAppId:g.appid,name:g.name.trim().slice(0,512),installed:false,
    playtimeMinutes:Number.isSafeInteger(g.playtime_forever) && g.playtime_forever>=0 ? g.playtime_forever : undefined,
    lastPlayedAt:Number.isSafeInteger(g.rtime_last_played) && g.rtime_last_played>=0 ? g.rtime_last_played*1000 : undefined,
    steamIcon:typeof g.img_icon_url === "string" && /^[a-f\d]{40}$/i.test(g.img_icon_url) ? g.img_icon_url : undefined
  }));
}
module.exports = {parseProfile,sanitize,owned};
