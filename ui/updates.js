'use strict';
(() => {
  const row=$('release'), button=$('releaseButton'), bar=$('releaseBar');
  let release=null, busy=false, nextCheck=0, announced='';
  function paint(title,hint,label,canClick=true){
    $('releaseTitle').textContent=title;
    $('releaseHint').textContent=hint;
    button.textContent=label;
    button.disabled=!canClick;
    row.classList.toggle('available',!!release);
  }
  function ready(hint='Новая версия приложения'){
    paint('Доступна Lumo '+release.version,hint,'Обновить');
  }
  async function checkVersion(manual=false){
    if (busy || (!manual && (document.hidden || Date.now()<nextCheck))) return;
    busy=true;
    if (!release) paint('Lumo 1.5.3','Проверяем обновления…','Проверка',false);
    try{
      const info=await call('checkUpdate');
      nextCheck=Date.now()+6*3600000;
      release=info.newer ? info : null;
      if(release){
        ready();
        if(announced!==info.version){
          announced=info.version;
          log('Доступна Lumo '+info.version);
          notify('Вышла Lumo '+info.version+' · нажмите «Обновить» под кнопкой подключения');
        }
      }else{
        paint('Lumo 1.5.3','Установлена последняя версия','Проверить');
        if(manual)notify('Обновлений пока нет');
      }
    }catch(e){
      nextCheck=Date.now()+1800000;
      if(release)ready();else paint('Lumo 1.5.3','Проверка не удалась','Повторить');
      if(manual)fail(e);
    }finally{busy=false;}
  }
  window.updateProgress=n=>{
    if(!window.installing)return;
    const percent=Math.min(100,Math.max(0,Math.floor(n)));
    bar.firstElementChild.style.width=percent+'%';
    paint('Lumo '+release.version,percent===100?'Проверка и установка…':'Загрузка обновления',percent+'%',false);
  };
  button.onclick=()=>{
    if(busy)return;
    if(!release)return checkVersion(true);
    if(st!=='off'||checking||selecting||switching||pending)return notify('Перед обновлением отключитесь и дождитесь завершения операций');
    const version=release.version;
    form('Обновить Lumo до '+version+'?',
      '<p>Размер загрузки — '+(release.size/1048576).toFixed(1).replace('.',',')+' МБ. Подписки и настройки сохранятся.</p><p>'+
      (android?'Android попросит подтвердить установку. При первом обновлении может понадобиться разрешение на установку из Lumo.':
      'После проверки файла приложение закроется и снова откроется после установки.')+'</p>',async()=>{
        if(busy||checking||pending||switching||selecting||st!=='off'||!release||version!==release.version)throw Error('Закройте это окно и повторите попытку');
        hide();
        busy=window.installing=true;
        drawControl();
        bar.hidden=false;
        window.updateProgress(0);
        try{
          await saving;
          await call('updateApp',{value:version});
          ready(android?'Подтвердите установку в Android':'Запущен установщик Windows');
        }catch(e){ready('Можно повторить загрузку');fail(e);}
        finally{busy=window.installing=false;bar.hidden=true;drawControl();}
      },'Скачать и установить');
  };
  setTimeout(()=>checkVersion(),1200);
  setInterval(()=>checkVersion(),15*60000);
  document.addEventListener('visibilitychange',()=>checkVersion());
})();
