# Сборка Lumo из исходного кода

Нужны Windows x64, PowerShell 7, curl.exe, tar.exe и .NET Framework 4.8. Для первого запуска требуется интернет. Скрипт build.ps1 загружает указанные в нём версии SDK и библиотек в локальный каталог .build и проверяет SHA-256 архивов. Убедитесь, что вам подходят условия Android SDK и сторонних компонентов. Системная установка Android Studio не требуется.

Откройте PowerShell в папке с этим файлом.

```powershell
.\build.ps1 -Target Windows
.\build.ps1 -Target Android
```

Обе цели можно собрать командой `.\build.ps1`. Для ПК установщик находится в .build\Lumo-Setup-x64.exe, для Android — в .build\Lumo.apk. Для выпуска новой версии измените versionCode в манифесте Android и сохраните ключ подписи.

Первый локальный запуск скрипта для Android создаёт файлы lumo-signing.p12 и lumo-signing.dpapi в .build. Пароль защищён DPAPI для текущей учётной записи Windows. Сохраните оба файла в защищённом месте и используйте их в .build при последующих сборках под той же учётной записью Windows. Ключ выпущенного APK в репозитории отсутствует. Установить сборку с другим ключом поверх выпущенного APK не получится.

## Структура

- ui — общий интерфейс, генератор конфигураций, анимации и локальные ресурсы.
- windows — клиент WebView2, управление Xray, системным прокси и областью уведомлений.
- android — Activity, сканер ZXing, VpnService, манифест и ресурсы.
- tests — тесты конфигураций и локального транспорта. Для запуска нужен Node.js 22 или новее. Тесты используют временные локальные порты и не меняют настройки Windows.

```powershell
node tests/validate.js .build/Lumo/xray.exe
node tests/hwid.js
node tests/select.js
node tests/tun.js
node tests/tun-dns.js .build/Lumo/xray.exe
node tests/tun-dns.js .build/Lumo/xray.exe --live
node tests/tun-ipv6.js .build/Lumo/xray.exe
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /out:.build\WindowsRoutes.exe tests\WindowsRoutes.cs
& .\.build\WindowsRoutes.exe (Resolve-Path .build\Lumo\Lumo.exe).Path
node tests/reality.js .build/Lumo/xray.exe
node tests/traffic.js .build/Lumo
node tests/reserve.js .build/Lumo
```

Для теста reserve.js нужен интернет. Он запускает локальные серверы, намеренно останавливает один из них и проверяет возврат трафика после восстановления. Служба проверки соединения Xray делает HTTPS-запрос к www.gstatic.com.

Тест tun-dns.js использует локальные входящие соединения вместо адаптера. Параметр --live включает запросы A и AAAA для www.gstatic.com через локальный VLESS и DNS через HTTPS. Во втором проходе тестовый сервер разрешает только резервный адрес 1.0.0.1. Тест tun-ipv6.js проверяет передачу TCP и UDP через локальный VLESS к ::1. WindowsRoutes проверяет выбор сетевого интерфейса для IPv4 и IPv6. Эти тесты не устанавливают драйвер и не меняют системные маршруты.

Тест tun.js проверяет конфигурацию. Для проверки самой службы Android подключитесь к тестовому серверу, откройте сайт из другого приложения и отключите VPN кнопкой Lumo. Проверьте, что интерфейс VPN и уведомление исчезли, а таймер сбросился. Повторите подключение без перезапуска Lumo и проверьте доступ из другого приложения. Отдельно проверьте отключение через уведомление и через настройки VPN Android. При проверке Windows TUN убедитесь, что маршрут до контрольного сайта идёт через адаптер Lumo, а после отключения тестовый адаптер и его маршруты удалены.

Подключение клиентского ядра передаётся через стандартный ввод на Windows и интерфейс AndroidLibXrayLite на Android. Тестовые ключи из tests не попадают в установочные пакеты.

Не добавляйте каталог .build в публичный репозиторий. Храните материалы подписи отдельно от опубликованных сборок.

Чтобы включить проверку Hysteria 2 в tests/traffic.js, задайте LUMO_TEST_CERT_DIR с путём к каталогу, где лежат тестовый сертификат cert.pem для localhost и его key.pem. Доверие к сертификату задаётся только для тестового соединения.

## Выпуск обновления

Клиенты сверяют updates/latest.txt с открытым ключом из windows/Updates.cs и android/Release.java. Для публикации очередной версии обновите номера версий в обоих клиентах, интерфейсе, установщике и манифесте Android. Увеличьте versionCode. Соберите оба пакета и подпишите APK тем же ключом Android.

В PowerShell 7 выполните команду с каталогом готовых файлов Lumo-Setup-x64.exe и Lumo-Android.apk и путём к отдельному ключу подписи списка обновлений. Ключ хранится вне репозитория в формате PKCS#8, защищённом DPAPI CurrentUser.

```powershell
./tools/sign-update.ps1 -Version $version -BuildDir $buildDir -KeyFile $keyFile
```

Опубликуйте файлы в GitHub Releases под тегом vX.Y.Z, сверьте контрольные суммы и только затем обновите updates/latest.txt в main. При сборке независимой версии замените адреса GitHub и открытый ключ на свои. Подпись списка обновлений не заменяет подпись издателя Windows.

