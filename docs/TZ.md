# 1. Общие сведения

## 1.1 Назначение
Мобильное приложение для изучения компьютерных сетей. Это не просто конспекты: в приложении есть уроки, интерактивные схемы, визуальная симуляция обмена пакетами, просмотр структуры пакетов, CLI-эмулятор сетевого оборудования, лабораторные работы, тренажёры и подготовка к сертификационным экзаменам.

Название — **Cryven** (бренд — без знаков Cisco и других вендоров; прежнее рабочее название — NetPath).

## 1.2 Цели продукта
- Дать **понимание**, а не заучивание: пользователь видит, *что* происходит в сети и *почему*.
- Подготовить к экзаменам начального и среднего уровня: CCNA 200-301 v2.0 (первый трек), далее MikroTik MTCNA, Huawei HCIA-Datacom, CompTIA Network+.
- Дать практику без реального оборудования, прямо на телефоне.

## 1.3 Целевая аудитория
- Студенты IT-направлений и выпускники колледжей.
- Начинающие сетевые инженеры, админы, специалисты техподдержки.
- Разработчики и DevOps, которым нужно понимать сети.
- Регион на старте — Узбекистан и русскоязычные страны СНГ.

## 1.4 Платформы
- iOS и Android — основные платформы.
- Веб-версия (из той же кодовой базы) — для работы с большим экраном, особенно песочницы.
- Планшеты — поддерживаются, в альбомной ориентации доступен расширенный режим песочницы.

## 1.5 Языки
- Интерфейс и контент — русский на старте; узбекский (латиница) и английский — заложены с первого дня (все тексты через i18n), добавляются по мере перевода.
- Термины всегда дублируются на английском (экзамены и документация — на английском).

## 1.6 Допущения (принять или изменить)
| Вопрос | Решение по умолчанию |
|---|---|
| Отдельное приложение или курс | Отдельное приложение |
| Бэкенд | Новый сервис по образцу Lumo |
| Языки | ru → uz, en |
| Монетизация | Freemium + подписка |
| Первый трек | «Основы сетей» + CCNA v2.0 |

## 1.7 Ограничения
- **Контент пишется заново.** Тексты сторонних книг (в т. ч. пересказы) в приложение не включаются. Источники фактов — открытые стандарты (RFC, IEEE), официальные программы экзаменов, общеизвестные знания.
- **Без образов реальных ОС оборудования.** Образы IOS и других вендорских систем распространять нельзя; эмуляция — собственная.
- **Без исполнения пользовательских сред на сервере.** Вся симуляция выполняется на устройстве пользователя. Сервер хранит только контент, прогресс и сохранённые проекты.
- **Товарные знаки.** Формулировки вида «подготовка к экзамену CCNA» с пометкой «не связано с Cisco Systems»; без логотипов и фирменных иконок вендоров.

# 2. Термины

| Термин | Значение |
|---|---|
| Трек | Учебная программа (Основы, CCNA, MikroTik…) |
| Модуль | Раздел трека (например, «Коммутация») |
| Урок | Последовательность блоков контента |
| Блок | Элемент урока: текст, схема, квиз, симуляция… |
| netsim | Ядро симуляции сети (TypeScript) |
| Топология | Набор устройств, интерфейсов и линков |
| Сценарий | Топология + действия для показа/обучения |
| Лаба | Топология + задание + автоматические проверки |
| Трасса (trace) | Журнал событий симуляции |
| Код причины | Объяснение, почему произошло событие |
| Инспектор | Просмотр пакета по полям и байтам |
| Цель программы | Пункт программы экзамена (например 2.5) |

# 3. Функциональные требования

## 3.1 Регистрация, профиль и онбординг
- Вход: телефон (SMS-код), e-mail + пароль, Apple ID, Google. Гостевой режим с ограничениями и переносом прогресса после регистрации.
- Онбординг (3–4 экрана):
  - цель: «понять сети», «сдать CCNA», «MikroTik», «работа»;
  - текущий уровень: короткий входной тест (8–10 вопросов) или «с нуля»;
  - дата экзамена (необязательно) → строится учебный план;
  - сколько минут в день готов заниматься (5/15/30/60).
- Профиль: имя, аватар, язык интерфейса, уведомления, тема (светлая/тёмная), статистика, сертификаты о прохождении треков.

## 3.2 Каталог и учебный путь
- Структура: **трек → модуль → урок**. Уроки привязаны к целям программы экзамена (например, «CCNA 2.5 Rapid PVST+»).
- Экран «Путь»: линейная лента уроков с открытием по мере прохождения; можно пропустить модуль через тест на знание.
- Ежедневный план: «сегодня — урок + 1 лаба + 10 карточек + 5 задач на подсети», рассчитывается из цели, даты экзамена и доступного времени.
- Карта покрытия программы: проценты освоения по доменам/целям (по урокам, тестам и лабам).

## 3.3 Уроки
Урок — набор блоков. Типы блоков:

| Блок | Описание |
|---|---|
| `text` | Markdown: заголовки, списки, таблицы, врезки |
| `callout` | «Простыми словами», «Для экзамена», «Ошибка» |
| `diagram` | Интерактивная схема (см. 3.6) |
| `sim` | Встроенный сценарий симуляции |
| `packet` | Инспектор конкретного пакета |
| `ladder` | Диаграмма обмена (лестница) |
| `quiz` | 1–5 вопросов с мгновенной проверкой |
| `cli` | Мини-задание в CLI (2–5 команд) |
| `trainer` | Встроенный тренажёр (например, подсети) |
| `cards` | Добавление карточек в повторение |
| `image` | Иллюстрация (SVG/PNG) |

Требования:
- Урок занимает 5–10 минут, можно прервать и продолжить с того же блока.
- После урока — итоговый мини-квиз и XP.
- Контент загружается с сервера и кешируется для офлайн-доступа.
- Термины в тексте кликабельны → всплывающее определение из глоссария.

## 3.4 Ядро симуляции netsim
**Назначение:** единый движок для анимации протоколов, инспектора пакетов, CLI, лаб и песочницы.

**Модель:**
- Устройства: ПК/хост, коммутатор L2, коммутатор L3, маршрутизатор, точка доступа (позже), сервер (DHCP/DNS/HTTP), «облако/Интернет», межсетевой экран (позже).
- Интерфейсы: тип (Ethernet/Gigabit/Serial-заглушка), MAC, IP-адреса (v4/v6), состояние, скорость/дуплекс, режим порта (access/trunk/routed), VLAN.
- Линки: между двумя интерфейсами, состояние, задержка, вероятность потерь (для демонстраций).
- Таблицы: MAC-адресов, ARP/ND, маршрутизации (с AD и метрикой), NAT, DHCP-аренд, DNS-кеш, STP-состояние портов, соседи OSPF.

**Протоколы по этапам:**

| Этап | Протоколы |
|---|---|
| MVP | Ethernet II, ARP, IPv4, ICMP (ping, traceroute) |
| 2 | 802.1Q, DHCPv4, DNS, UDP, TCP (handshake, окно, FIN/RST), статическая маршрутизация, коммутация L3 |
| 3 | STP/RSTP, LACP, NAT/PAT, ACL, HTTP (упрощ.) |
| 4 | OSPFv2 (одна область), IPv6 + NDP/SLAAC, OSPFv3, HSRP/VRRP |
| 5 | Syslog, SNMP, SSH (модельно), Wi-Fi (ассоциация, упрощённо) |

**Пакеты — реальные байты:**
- Каждый протокол реализуется кодеком: `encode(fields) → bytes`, `decode(bytes) → fields`, с корректными контрольными суммами.
- Для каждого поля хранится описание: имя, смещение, длина (бит/байт), значение, расшифровка, ссылка на RFC/стандарт, текст «зачем это поле».

**Трасса событий:** каждое событие содержит момент времени, устройство, интерфейс, направление (in/out/drop/internal), байты кадра, тип события и **код причины** с параметрами. Примеры кодов причины:
- `SW_FLOOD_UNKNOWN_DST` — «MAC получателя нет в таблице → рассылка во все порты VLAN 10, кроме входящего»;
- `RT_LPM_CHOSEN` — «из маршрутов /16 и /24 выбран /24 как более точный»;
- `ACL_DENY` — «ACL 101, строка 20: deny tcp any host 10.1.1.10 eq 22»;
- `ARP_CACHE_MISS` — «адреса 10.0.0.1 нет в ARP-кеше → пакет ждёт, отправлен ARP-запрос».

Тексты причин — шаблоны с параметрами, переводятся через i18n.

**Управление временем:** запуск, пауза, шаг вперёд, **шаг назад**, скорость 0,25×–4×, перемотка к событию. Симуляция детерминирована (фиксированное зерно для случайных величин), поэтому любой сценарий воспроизводится одинаково.

**Экспорт:** трасса → файл `.pcap` (открывается в Wireshark). Позже — импорт `.pcap` для просмотра в инспекторе.

**Производительность:** топология до 30 устройств, до 5 000 событий в сценарии; расчёт быстрее реального времени на среднем Android-телефоне; ядро без зависимостей от UI, работает и на сервере (для тестов).

## 3.5 Визуализация обмена пакетами
Четыре синхронизированных представления одной трассы (переключаются вкладками или показываются вместе на планшете):

1. **Схема сети.** Устройства и линки; пакеты анимированно движутся по линкам, цвет — по протоколу; «облачко» над устройством с кратким объяснением шага; отброшенный пакет — красный крестик с причиной.
2. **Диаграмма обмена (лестница).** Вертикальные линии участников, стрелки сообщений с подписями (DHCP Discover/Offer/Request/Ack; SYN, SYN-ACK, ACK). Нажатие на стрелку → инспектор пакета.
3. **Инспектор пакета** (как в Wireshark):
   - дерево уровней: Ethernet → 802.1Q → IP → TCP → данные;
   - поля с значениями и расшифровкой («Flags: 0x012 = SYN, ACK»);
   - hex/бинарная панель; выбор поля подсвечивает его байты и наоборот;
   - режим «как меняется пакет»: сравнение одного пакета до и после маршрутизатора (MAC заменены, TTL −1, контрольная сумма пересчитана) или до и после NAT;
   - режим «собери заголовок»: пользователь сам заполняет поля (учебное задание).
4. **Таблицы устройств в динамике:** MAC-таблица, ARP-кеш, таблица маршрутизации, NAT-трансляции — изменения подсвечиваются на шаге, где они произошли.

**Библиотека «Как работает протокол»:** готовые сценарии с пояснениями, доступные из каталога и из уроков, например: ARP, ping через маршрутизатор, DHCP DORA и relay, DNS-запрос (рекурсия), TCP handshake/передача/закрытие, потеря пакета и повторная передача, VLAN и trunk, inter-VLAN, STP-выборы и реакция на обрыв, NAT/PAT, OSPF-соседство, traceroute.

## 3.6 Интерактивные схемы
Отдельный тип контента для понятий, которые не являются симуляцией:
- модели OSI и TCP/IP с инкапсуляцией (анимация «обёртывания» данных заголовками);
- структуры заголовков (Ethernet, IPv4, IPv6, TCP, UDP) — интерактивная «линейка» бит;
- адресация: двоичное представление IP, маска, разбиение сети на подсети (визуальная полоса адресного пространства);
- топологии (звезда, кольцо, ячеистая), иерархия campus (access/distribution/core), spine-leaf;
- типы кабелей и разъёмы, схемы обжима T568A/B;
- Wi-Fi: каналы 2,4/5/6 ГГц и их перекрытие;
- сравнительные таблицы (TCP vs UDP, RADIUS vs TACACS+…).

Схемы описываются данными (JSON) и рендерятся универсальным компонентом; поддерживают масштаб, нажатие на элемент → пояснение.

## 3.7 CLI-эмулятор
- Терминал с синтаксисом, близким к Cisco IOS (первая реализация), позже — MikroTik RouterOS и Huawei VRP поверх той же модели устройства.
- Грамматика команд описывается таблицей: дерево режимов (user / privileged / global config / interface / router / line), аргументы и их типы, сокращения (`sh ip int br`), `?` (подсказка), Tab (дополнение), история, `do` в режиме конфигурации, `no`-форма.
- Команды меняют модель устройства в netsim; `show`-команды формируют вывод из текущего состояния.
- Набор команд MVP CLI (~100–150): базовая настройка, интерфейсы, VLAN/trunk, STP, EtherChannel, статические маршруты, OSPF, DHCP, NAT, ACL, port security, SSH/линии, проверочные `show` и `ping/traceroute`.
- Ошибки — как на реальном оборудовании (`% Invalid input detected at '^' marker.`), плюс учебная подсказка по запросу.
- Мобильный ввод: панель быстрых клавиш (Tab, ?, стрелки истории, Ctrl+Z, часто используемые слова), автодополнение подсказками над клавиатурой.

## 3.8 Лабораторные работы
- Лаба = топология + стартовые конфигурации + задание (шаги) + **проверки результата** + подсказки + разбор.
- **Проверяется результат, а не набранные команды.** Типы проверок:

| Тип проверки | Пример |
|---|---|
| `reachability` | PC1 пингует 10.0.2.10 |
| `iface_state` | Gi0/1 up/up |
| `iface_mode` | Gi0/1 trunk, разрешены VLAN 10,20 |
| `route_present` | на R1 есть O 10.2.0.0/24 |
| `table_entry` | в NAT есть трансляция для 192.168.1.10 |
| `config_value` | hostname = R1 |
| `trace_contains` | ARP-запрос не ушёл в VLAN 20 |
| `stp_role` | SW1 — root для VLAN 10 |
| `neighbor` | OSPF-сосед 2.2.2.2 в FULL |

- Режимы: «с подсказками» (шаги по одному, проверка после каждого) и «экзамен» (только задание и таймер).
- Подсказки — ступенчатые: намёк → нужная команда → полное решение (уменьшает начисление XP).
- Лабы-поиск неисправностей: стартовая конфигурация содержит ошибки, нужно найти и исправить.
- После завершения — разбор: что проверялось, эталонное решение, связь с теорией (ссылки на уроки).
- Состояние лабы сохраняется локально и синхронизируется (продолжить на другом устройстве).

## 3.9 Песочница
- Свободное построение топологии: добавить устройство, соединить порты, настроить через CLI или формы, запустить трафик (ping, HTTP-запрос, DHCP-клиент).
- На телефоне — упрощённый режим (шаблоны топологий + редактирование настроек); полноценный редактор — на планшете и в веб-версии.
- Сохранение проектов в облаке, экспорт/импорт файла проекта, экспорт `.pcap`, ссылка «поделиться» (только чтение).

## 3.10 Тренажёры
Генераторы бесконечных задач с мгновенной проверкой и статистикой по навыкам:
- двоичное ↔ десятичное ↔ шестнадцатеричное;
- IPv4: сеть, broadcast, диапазон хостов, число хостов по маске/префиксу;
- разбиение на подсети и VLSM (по требованиям к числу хостов);
- суммаризация маршрутов;
- wildcard-маски;
- IPv6: сокращение/развёртывание адреса, тип адреса, EUI-64, префиксы;
- «чей маршрут победит» (longest prefix match, AD, метрика);
- порты и протоколы (быстрые карточки на время).

Режимы: тренировка (без таймера, с разбором), спринт (60 секунд), ежедневный вызов. Статистика: точность и среднее время по каждому навыку.

## 3.11 Карточки с интервальным повторением
- Колоды: термины, команды, порты, значения AD, уровни syslog, поля заголовков и т. д. Карточки добавляются автоматически из пройденных уроков и вручную.
- Алгоритм FSRS (как в Lumo), оценки «Снова / Трудно / Хорошо / Легко».
- Ежедневная очередь входит в учебный план.

## 3.12 Тесты и пробный экзамен
- Банк вопросов с привязкой к целям программы, сложностью и объяснением ответа.
- Типы вопросов: один ответ, несколько ответов, сопоставление (drag-and-drop), упорядочивание, ввод значения, «вопрос по выводу команды», «вопрос по схеме/симуляции».
- Тест по модулю, тест по слабым темам (подбор по статистике ошибок), **пробный экзамен**: длительность и распределение вопросов по весам доменов программы, без возврата к предыдущим вопросам (как на реальном экзамене — настраивается), итоговый отчёт по доменам.

## 3.13 Справочник
- Глоссарий терминов (ru/uz/en), со ссылками на уроки.
- Справочник протоколов: краткое описание, формат заголовка (инспектор), сценарий-пример, связанные команды.
- Справочник команд CLI с поиском.
- Таблицы: порты, AD, типы ICMP, классы PoE, категории кабелей и т. п.
- Офлайн-доступ ко всему справочнику.

## 3.14 Прогресс и мотивация
- XP за уроки, лабы, тесты, тренажёры; уровни; серия дней (streak) с «заморозками»; ежедневная цель.
- Достижения (первая лаба, 100 подсетей без ошибок, OSPF-мастер…).
- Статистика: время, точность, покрытие программы, прогноз готовности к экзамену.
- Сертификат о прохождении трека (PDF, с проверочным кодом) — не путать с официальным сертификатом вендора.
- Таблица лидеров (по желанию пользователя, только никнейм).

## 3.15 ИИ-наставник (этап 3)
- «Объясни, почему мой ответ неверный» — по вопросу теста или результату лабы.
- Разбор конфигурации в лабе: пользователь просит подсказку, ИИ получает задание, состояние устройств и трассу (без персональных данных) и даёт наводящий ответ, не решение целиком.
- Тренировка по новой теме CCNA v2.0 «ИИ в эксплуатации сети»: оценка рекомендаций ИИ-ассистента, составление промптов.
- Лимиты запросов в бесплатном тарифе; журнал запросов для контроля качества и стоимости.

## 3.16 Подписка и оплата
- Бесплатно: трек «Основы» (часть), тренажёр подсетей, справочник, 1–2 лабы на модуль, ограниченное число сценариев симуляции.
- Подписка (месяц/год): все треки, лабы, CLI, песочница, пробные экзамены, ИИ-наставник.
- Оплата в приложении — через App Store / Google Play (обязательно для цифрового контента в мобильных магазинах). В веб-версии — локальные платёжные системы (Payme, Click) и карты.
- Промокоды, пробный период 7 дней, групповые лицензии для учебных центров (этап 4).

## 3.17 Уведомления
- Push: напоминание о ежедневной цели, о карточках к повторению, об угрозе потери серии, о новом контенте.
- Настройки времени и частоты; тихие часы.

## 3.18 Офлайн-режим
- Скачанные уроки, сценарии, лабы, справочник и тренажёры работают без сети.
- Прогресс копится локально (очередь событий) и синхронизируется при появлении сети; конфликты — по принципу «последняя запись по времени события» для состояния, «сумма» для XP и статистики.

## 3.19 Админ-панель и управление контентом
- Веб-админка для авторов и редакторов:
  - треки, модули, уроки (визуальный редактор блоков + JSON-режим), предпросмотр как на телефоне;
  - сценарии и лабы: редактор топологии, стартовые конфигурации, проверки, **прогон эталонного решения** перед публикацией;
  - банк вопросов, карточки, глоссарий, справочник;
  - переводы: статус перевода каждого элемента по языкам;
  - версии и статусы (черновик → на проверке → опубликовано), журнал изменений.
- Управление пользователями, подписками, промокодами; аналитика (воронка, удержание, сложные вопросы и лабы с низкой проходимостью).
- Роли: администратор, редактор, автор, переводчик, поддержка.
# 4. Нефункциональные требования

| Требование | Значение |
|---|---|
| Платформы | iOS 16+, Android 9+, веб (Chrome, Safari) |
| Анимация | 60 fps на среднем Android (2022 г.) |
| Запуск приложения | холодный старт ≤ 3 с |
| Размер сборки | ≤ 60 МБ без кешированного контента |
| Офлайн | уроки, лабы, тренажёры, справочник |
| Доступность | масштаб шрифта, контраст, VoiceOver/TalkBack |
| Темы | светлая и тёмная |
| Локализация | ru, uz (лат.), en; без «зашитых» строк |

**Безопасность и данные:**
- Пароли — хеш (argon2/bcrypt); токены доступа с коротким сроком жизни + refresh; HTTPS везде.
- На сервере не исполняется пользовательский код и не запускаются пользовательские среды — вся симуляция на клиенте.
- Минимум персональных данных; удаление аккаунта из приложения (требование App Store/Google Play).
- В запросы к ИИ не передаются персональные данные; содержимое пользовательских проектов — только по явному действию пользователя.
- Секреты — только в переменных окружения сервера, не в репозитории и не в сборке приложения.
- Логи без персональных данных; резервное копирование БД ежедневно, хранение 14 дней.

**Качество:**
- Ядро netsim: модульные тесты кодеков (сравнение с эталонными байтами из реальных захватов), тесты протоколов, «золотые трассы» для каждого сценария и лабы (сохранённая трасса сравнивается после любых изменений).
- Каждая лаба перед публикацией проходит автоматический прогон эталонного решения — все проверки должны быть зелёными.
- Клиент: проверка типов, линтер, тесты компонентов; e2e-сценарии на ключевых экранах.
- Бэкенд: тесты API и миграций.

**Аналитика:** события обучения (начат/завершён урок, ответ на вопрос, шаг лабы, использование подсказки, ошибка CLI), воронки онбординга и подписки, удержание D1/D7/D30. Без передачи данных сторонним рекламным сетям.

# 5. Архитектура

```
 ┌──────────────────────── Клиент (Expo / React Native, TypeScript) ──────┐
 │  Экраны: Путь · Урок · Симуляция · Инспектор · CLI · Лаба · Песочница  │
 │          Тренажёры · Карточки · Тесты · Справочник · Профиль           │
 │  Рендер: Skia + Reanimated (схемы, анимация пакетов)                   │
 │  Локальное хранилище: SQLite (кеш контента, офлайн-очередь прогресса)  │
 │  ┌──────────────── пакет netsim (чистый TypeScript) ────────────────┐  │
 │  │ модель сети · планировщик событий · кодеки протоколов · трасса   │  │
 │  │ CLI-грамматики (IOS, позже RouterOS/VRP) · проверки лаб · pcap   │  │
 │  └──────────────────────────────────────────────────────────────────┘  │
 └───────────────────────────────┬────────────────────────────────────────┘
                                 │ HTTPS / JSON (REST)
 ┌───────────────────────────────┴────────────────────────────────────────┐
 │ Бэкенд: FastAPI + PostgreSQL + Alembic (по образцу Lumo)               │
 │ модули: auth · content · progress · srs · exams · labs · billing · ai  │
 │ хранилище файлов (S3-совместимое): иллюстрации, аудио, экспорт         │
 │ фоновые задачи: проверка покупок, уведомления, отчёты                  │
 └────────────────────────────────────────────────────────────────────────┘
 ┌────────────────────────────────────────────────────────────────────────┐
 │ Админка (веб): контент, лабы, переводы, пользователи, аналитика        │
 │ Тот же netsim используется для предпросмотра и прогона эталонов        │
 └────────────────────────────────────────────────────────────────────────┘
```

**Решения:**
- **Монорепозиторий:** `packages/netsim` (ядро), `packages/content-schema` (типы и валидация форматов контента), `apps/mobile` (Expo), `apps/admin` (веб), `services/api` (FastAPI).
- **netsim — общий для клиента, админки и тестов.** Одна реализация → лабы проверяются одинаково везде.
- **Контент как данные.** Уроки, сценарии, лабы, вопросы хранятся в БД как версионированный JSON (JSONB), проходят валидацию схемой при сохранении. Исходники контента также можно вести в Git (YAML/JSON) и импортировать в БД командой.
- **Публикация контента без обновления приложения;** клиент кеширует опубликованные версии и обновляет по `content_version`.
- **Бэкенд по образцу Lumo:** переиспользуются проверенные решения (авторизация, FSRS, XP и серии, учебный путь, i18n в JSONB), но база и сервис — отдельные, т. к. модели Lumo заточены под японский язык.
- **Выбор библиотек рендера** (Skia, Reanimated, жесты) — после проверки совместимости с актуальной версией Expo SDK на этапе прототипа.

# 6. Форматы данных

## 6.1 Топология
```
{
  "devices": [
    {"id": "pc1", "type": "host", "name": "PC1", "pos": [80, 300],
     "ifaces": [{"id": "eth0", "mac": "00:50:79:66:68:01"}]},
    {"id": "sw1", "type": "switch_l2", "name": "SW1", "pos": [260, 300],
     "ifaces": [{"id": "Gi0/1"}, {"id": "Gi0/2"}, {"id": "Gi0/3"}]},
    {"id": "r1", "type": "router", "name": "R1", "pos": [440, 300],
     "ifaces": [{"id": "Gi0/0"}, {"id": "Gi0/1"}]}
  ],
  "links": [
    {"a": ["pc1", "eth0"], "b": ["sw1", "Gi0/1"]},
    {"a": ["sw1", "Gi0/3"], "b": ["r1", "Gi0/0"]}
  ]
}
```

## 6.2 Стартовая конфигурация и сценарий
```
{
  "topology_id": 12,
  "configs": {
    "pc1": {"ip": "10.0.1.10/24", "gw": "10.0.1.1"},
    "r1":  {"cli": ["interface Gi0/0", " ip address 10.0.1.1 255.255.255.0",
                    " no shutdown"]}
  },
  "actions": [
    {"at": 0, "device": "pc1", "do": "ping", "args": {"dst": "10.0.2.20",
                                                      "count": 1}}
  ],
  "focus": ["arp", "icmp"],
  "narration": [
    {"on_reason": "ARP_CACHE_MISS", "text_key": "scn.arp.why_request"}
  ]
}
```

## 6.3 Событие трассы (в памяти клиента и в эталонах тестов)
```
{
  "seq": 17, "t_us": 1830,
  "device": "sw1", "iface": "Gi0/1", "dir": "in",
  "kind": "frame",
  "bytes": "ffffffffffff0050796668010806...",
  "reason": {"code": "SW_FLOOD_UNKNOWN_DST",
             "params": {"vlan": 10, "out": ["Gi0/2", "Gi0/3"]}},
  "table_changes": [
    {"table": "mac", "op": "add",
     "row": {"vlan": 10, "mac": "0050.7966.6801", "port": "Gi0/1"}}
  ]
}
```

## 6.4 Лабораторная
```
{
  "topology_id": 20,
  "initial": {"sw1": {"cli": []}, "sw2": {"cli": []}},
  "tasks": [
    {"id": "t1", "text_key": "lab.vlan1.t1", "checks": ["c1", "c2"]},
    {"id": "t2", "text_key": "lab.vlan1.t2", "checks": ["c3"]}
  ],
  "checks": [
    {"id": "c1", "type": "iface_mode",
     "device": "sw1", "iface": "Gi0/24", "mode": "trunk",
     "allowed_vlans": [10, 20]},
    {"id": "c2", "type": "iface_mode",
     "device": "sw1", "iface": "Gi0/1", "mode": "access", "vlan": 10},
    {"id": "c3", "type": "reachability",
     "from": "pc1", "to": "10.0.10.20", "expect": true}
  ],
  "hints": {"t1": ["lab.vlan1.h1", "lab.vlan1.h2", "lab.vlan1.h3"]},
  "solution": {"sw1": ["vlan 10", "vlan 20", "interface Gi0/24",
                       " switchport mode trunk"]},
  "time_limit_min": 20
}
```

## 6.5 Урок (блоки)
```
{
  "blocks": [
    {"type": "text", "md_key": "les.arp.intro"},
    {"type": "sim", "scenario_id": 3, "mode": "watch",
     "autoplay": false, "show": ["topology", "ladder"]},
    {"type": "packet", "scenario_id": 3, "event_seq": 2,
     "highlight": ["arp.opcode", "arp.target_ip"]},
    {"type": "callout", "kind": "exam", "md_key": "les.arp.exam"},
    {"type": "quiz", "question_ids": [101, 102, 103]}
  ]
}
```
Тексты хранятся отдельно, по ключам и языкам (см. таблицу `i18n_strings`) — это упрощает перевод и учёт его статуса.

Актуальный формат — v1 в `docs/CONTRACTS.md`, раздел 3: ссылки по строковым id (`"scenario": "ping-via-router"`), а не по числовым id БД, как в примере выше.
# 7. Схема базы данных (PostgreSQL)

Ниже — примерная схема. Типы упрощены: `id` — `bigint`/`serial`, `ts` — `timestamptz`, `jsonb` — JSON с валидацией схемой на уровне приложения. Тексты интерфейса и контента хранятся по ключам в `i18n_strings` (поля `*_key`).

## 7.1 Общая картина связей

```
users ─┬─< auth_identities     tracks ─┬─< objectives (цели программы)
       ├─< auth_sessions               ├─< modules ─< lessons ─< lesson_versions
       ├─< devices                     ├─< labs
       ├── user_goals ── tracks        ├─< questions
       ├── user_stats                  ├─< exam_blueprints
       ├─< lesson_progress >── lessons └─< flashcards
       ├─< lab_attempts >── labs ── topologies ──< scenarios
       ├─< sandbox_projects
       ├─< quiz_answers >── questions >── objectives
       ├─< exam_attempts >── exam_blueprints
       ├─< card_progress >── flashcards
       ├─< trainer_stats / trainer_sessions
       ├─< objective_mastery >── objectives
       ├─< xp_events, user_achievements, certificates
       ├─< subscriptions >── plans
       ├─< ai_threads ─< ai_messages
       └─< learning_events (журнал для аналитики и офлайн-синхронизации)

lessons >─< objectives (lesson_objectives)
labs >─< objectives (lab_objectives)
```
`─<` — «один ко многим», `>─<` — «многие ко многим».

## 7.2 Пользователи и доступ

```
users
  id              bigserial PK
  display_name    varchar(80)
  email           varchar(254) UNIQUE NULL
  phone           varchar(20)  UNIQUE NULL
  password_hash   varchar(255) NULL       -- нет при входе через Apple/Google
  avatar_url      text NULL
  locale          varchar(5)  default 'ru' -- ru | uz | en
  timezone        varchar(40) default 'Asia/Tashkent'
  role            varchar(16) default 'learner' -- learner|author|editor|admin
  is_guest        boolean default false
  created_at, last_login_at  ts
  deleted_at      ts NULL                  -- мягкое удаление

auth_identities                            -- способы входа
  id PK, user_id FK users
  provider        varchar(16)              -- phone|email|apple|google
  subject         varchar(255)             -- id у провайдера / номер / почта
  UNIQUE (provider, subject)

auth_sessions
  id PK, user_id FK
  refresh_hash    varchar(128)             -- хеш refresh-токена
  device_id FK devices NULL
  created_at, expires_at, revoked_at  ts

devices
  id PK, user_id FK
  platform        varchar(10)              -- ios|android|web
  push_token      text NULL
  app_version     varchar(20)
  last_seen_at    ts

user_goals                                 -- онбординг и учебный план
  user_id         PK FK users
  goal            varchar(20)              -- understand|ccna|mikrotik|job
  track_id        FK tracks NULL
  exam_date       date NULL
  daily_minutes   smallint default 15
  level_estimate  smallint NULL            -- по входному тесту, 0..100
  updated_at      ts
```

## 7.3 Контент

```
tracks
  id PK, slug varchar UNIQUE               -- basics | ccna-v2 | mtcna
  title_key, description_key  varchar
  vendor          varchar(20) NULL         -- cisco|mikrotik|huawei|neutral
  exam_code       varchar(20) NULL         -- 200-301
  exam_version    varchar(10) NULL         -- 2.0
  position        int
  is_free         boolean
  status          varchar(10)              -- draft|published|archived

objectives                                 -- пункты программы экзамена
  id PK, track_id FK
  code            varchar(10)              -- '2.5', '2.5.a'
  parent_id       FK objectives NULL
  title_key       varchar
  weight_pct      numeric(5,2) NULL        -- вес домена, например 25
  UNIQUE (track_id, code)

modules
  id PK, track_id FK, slug, title_key, position int, is_free boolean

lessons
  id PK, module_id FK, slug, title_key
  position        int
  est_minutes     smallint
  is_free         boolean
  published_version_id  FK lesson_versions NULL

lesson_versions                            -- версии содержимого урока
  id PK, lesson_id FK
  version         int
  blocks          jsonb                    -- массив блоков (см. 6.5)
  status          varchar(10)              -- draft|review|published
  author_id FK users, created_at, published_at  ts
  UNIQUE (lesson_id, version)

lesson_objectives (lesson_id FK, objective_id FK) PK (оба)

i18n_strings                               -- все тексты контента и UI
  key             varchar(200)
  locale          varchar(5)
  text            text                     -- markdown
  status          varchar(10)              -- draft|review|done
  updated_by FK users, updated_at ts
  PRIMARY KEY (key, locale)

media_assets
  id PK, kind varchar(10)                  -- svg|png|audio
  url text, sha256 char(64), width, height int, alt_key varchar

glossary_terms
  id PK, slug UNIQUE, term_key, definition_key
  en_term         varchar(120)
  tags            text[]

diagrams                                   -- интерактивные схемы (3.6)
  id PK, slug UNIQUE, kind varchar(30), data jsonb, version int

topologies
  id PK, slug UNIQUE
  data            jsonb                    -- устройства и линки (6.1)
  version         int

scenarios                                  -- «Как работает протокол»
  id PK, slug UNIQUE, topology_id FK
  title_key       varchar
  data            jsonb                    -- конфиги, действия, пояснения
  protocols       text[]                   -- {arp,icmp}
  kind            varchar(10)              -- watch|guided
  is_free         boolean
  version         int, status varchar(10)
  golden_trace_sha256  char(64)            -- контроль эталонной трассы

labs
  id PK, slug UNIQUE, track_id FK, module_id FK NULL
  title_key       varchar
  kind            varchar(12)              -- config|troubleshoot
  difficulty      smallint                 -- 1..5
  est_minutes     smallint
  topology_id     FK topologies
  data            jsonb                    -- задания, проверки, решение
  is_free         boolean
  version         int, status varchar(10)
  solution_verified_at  ts NULL            -- эталон прогнан и прошёл

lab_objectives (lab_id FK, objective_id FK) PK (оба)

questions
  id PK, track_id FK, objective_id FK NULL
  type            varchar(12)  -- single|multi|match|order|input|cli|sim
  difficulty      smallint
  body            jsonb        -- текст (ключ), варианты, медиа, сценарий
  answer          jsonb        -- правильный ответ
  explanation_key varchar
  version int, status varchar(10)
  answered_total, answered_correct  int    -- агрегаты для аналитики

exam_blueprints                            -- пробные экзамены
  id PK, track_id FK, title_key
  duration_min    smallint                 -- 120
  question_count  smallint
  rules           jsonb                    -- веса по доменам, типы
  allow_back      boolean

flashcards
  id PK, track_id FK NULL, deck_slug varchar(40)
  front, back     jsonb                    -- ключи текстов, медиа
  source_lesson_id FK lessons NULL
  version int

content_releases                           -- версия контента для кеша
  id PK, created_at ts, notes text
  manifest        jsonb                    -- id и версии опубликованного
```

## 7.4 Прогресс обучения

```
lesson_progress
  user_id FK, lesson_id FK                 PK (user_id, lesson_id)
  version         int                      -- версия урока
  status          varchar(12)              -- started|completed
  last_block      smallint
  score_pct       smallint NULL
  started_at, completed_at  ts

scenario_views
  user_id FK, scenario_id FK               PK (оба)
  completed       boolean
  views           int
  last_at         ts

lab_attempts
  id PK, user_id FK, lab_id FK, lab_version int
  mode            varchar(8)               -- guided|exam
  status          varchar(12)  -- in_progress|passed|failed|abandoned
  checks_passed, checks_total  smallint
  hints_used      smallint
  state           jsonb        -- конфигурации устройств (для продолжения)
  check_results   jsonb        -- {c1: true, c2: false, ...}
  score           smallint
  started_at, finished_at  ts, duration_s int
  INDEX (user_id, lab_id)

sandbox_projects
  id PK, user_id FK, title varchar(120)
  data            jsonb                    -- топология + конфиги
  share_token     varchar(32) UNIQUE NULL  -- ссылка «только чтение»
  created_at, updated_at  ts

quiz_answers
  id PK, user_id FK, question_id FK, question_version int
  context         varchar(10)              -- lesson|test|exam|daily
  context_id      bigint NULL              -- id урока или попытки
  answer          jsonb
  is_correct      boolean
  time_ms         int
  created_at      ts
  INDEX (user_id, created_at)

exam_attempts
  id PK, user_id FK, blueprint_id FK
  question_ids    bigint[]                 -- порядок вопросов
  started_at, finished_at  ts
  score_pct       smallint
  by_domain       jsonb                    -- {"1": 72, "2": 64, ...}
  status          varchar(12)              -- in_progress|finished|expired

trainer_sessions
  id PK, user_id FK
  skill           varchar(30)              -- subnet_hosts|vlsm|ipv6_eui64
  mode            varchar(10)              -- practice|sprint|daily
  correct, total  smallint
  duration_s      int, created_at ts

trainer_stats                              -- агрегаты по навыкам
  user_id FK, skill varchar(30)            PK (оба)
  attempts, correct  int
  avg_ms          int
  best_sprint     smallint
  updated_at      ts

card_progress                              -- FSRS, как в Lumo
  user_id FK, card_id FK flashcards        PK (оба)
  stability, difficulty  real NULL
  state           varchar(10)              -- new|learning|review|relearning
  lapses          int
  due_at, last_review_at  ts
  INDEX (user_id, due_at)

card_reviews
  id PK, user_id FK, card_id FK
  rating          smallint                 -- 1..4
  elapsed_days, scheduled_days  int
  reviewed_at     ts

objective_mastery                          -- освоение пунктов программы
  user_id FK, objective_id FK              PK (оба)
  mastery         real                     -- 0..1, пересчёт по событиям
  updated_at      ts

study_plans
  user_id FK, track_id FK                  PK (оба)
  exam_date       date NULL
  daily_minutes   smallint
  plan            jsonb                    -- план по неделям/дням
  generated_at    ts

learning_events                            -- журнал и офлайн-синхронизация
  id bigserial PK, user_id FK
  client_event_id uuid UNIQUE              -- защита от повторной отправки
  type            varchar(40)              -- lesson.complete, lab.check...
  entity, entity_id   varchar(20), bigint
  payload         jsonb
  client_ts, server_ts  ts
  INDEX (user_id, server_ts)
```

## 7.5 Мотивация

```
user_stats
  user_id PK FK
  xp_total        int
  level           smallint
  streak_current, streak_best  int
  last_active_date  date
  freezes_left    smallint

xp_events
  id PK, user_id FK
  source          varchar(20)              -- lesson|lab|exam|trainer|card
  source_id       bigint
  amount          int
  created_at      ts
  UNIQUE (user_id, source, source_id)      -- XP не начисляется дважды

achievements
  id PK, slug UNIQUE, title_key, icon, rule jsonb

user_achievements
  user_id FK, achievement_id FK            PK (оба)
  earned_at       ts

certificates                               -- о прохождении трека
  id PK, user_id FK, track_id FK
  code            varchar(16) UNIQUE       -- для проверки подлинности
  issued_at ts, pdf_url text
```

## 7.6 Подписки и оплата

```
plans
  id PK, slug UNIQUE                       -- pro_month | pro_year
  period          varchar(6)               -- month|year
  price_minor     int, currency char(3)
  store_product_ids  jsonb                 -- {apple: "...", google: "..."}
  entitlements    text[]                   -- {labs,cli,sandbox,exams,ai}

subscriptions
  id PK, user_id FK, plan_id FK
  store           varchar(10)  -- apple|google|payme|click|promo|org
  status          varchar(12)  -- trial|active|grace|expired|canceled
  original_tx_id  varchar(100) NULL        -- id транзакции в магазине
  started_at, current_period_end, canceled_at  ts
  auto_renew      boolean
  UNIQUE (store, original_tx_id)

payment_events                             -- уведомления магазинов/платёжек
  id PK, subscription_id FK NULL
  store, type     varchar(20)
  raw             jsonb
  received_at     ts

promo_codes
  id PK, code varchar(20) UNIQUE
  entitlements    text[], days int
  max_uses, used  int
  expires_at      ts

promo_redemptions (code_id FK, user_id FK, redeemed_at ts) PK (code_id, user_id)

organizations / org_members                -- этап 4: учебные центры
  organizations: id, name, seats int, plan_id FK, valid_until ts
  org_members:   org_id FK, user_id FK, role (admin|student), PK (оба)
```

## 7.7 ИИ-наставник

```
ai_threads
  id PK, user_id FK
  context_type    varchar(12)              -- question|lab|lesson|free
  context_id      bigint NULL
  created_at      ts

ai_messages
  id PK, thread_id FK
  role            varchar(10)              -- user|assistant|system
  content         text
  model           varchar(40)
  tokens_in, tokens_out  int
  cost_usd        numeric(10,5)
  created_at      ts

ai_usage_daily                             -- лимиты по тарифу
  user_id FK, day date                     PK (оба)
  requests, tokens  int
```

## 7.8 Администрирование

```
audit_log
  id PK, user_id FK                        -- кто изменил
  action          varchar(20)              -- create|update|publish|delete
  entity          varchar(30), entity_id bigint
  diff            jsonb
  created_at      ts
```

**Ключевые индексы:** `card_progress (user_id, due_at)` — очередь повторений; `learning_events (user_id, server_ts)` — история; `quiz_answers (question_id)` — статистика сложности вопросов; `lab_attempts (lab_id, status)` — проходимость лаб; частичные индексы `WHERE status = 'published'` на контентных таблицах.

# 8. Основные методы API

| Метод | Назначение |
|---|---|
| `POST /auth/otp`, `/auth/verify` | Вход по телефону |
| `POST /auth/oauth/{provider}` | Apple / Google |
| `POST /auth/refresh`, `/auth/logout` | Токены |
| `GET/PUT /me`, `/me/goals` | Профиль, цели |
| `DELETE /me` | Удаление аккаунта |
| `GET /content/manifest` | Версия контента и список изменений |
| `GET /tracks`, `/tracks/{slug}` | Каталог, модули, уроки |
| `GET /lessons/{id}` | Урок (опубликованная версия) |
| `GET /scenarios/{id}`, `/labs/{id}` | Сценарий, лаба |
| `GET /i18n/{locale}?since=` | Тексты по ключам |
| `POST /sync/events` | Пакет событий из офлайн-очереди |
| `GET /progress` | Сводный прогресс |
| `POST /labs/{id}/attempts` | Старт/сохранение лабы |
| `GET /cards/due`, `POST /cards/review` | Повторение |
| `POST /exams/{bp}/attempts` | Пробный экзамен |
| `GET/POST /sandbox` | Проекты песочницы |
| `POST /billing/verify` | Проверка покупки |
| `POST /billing/webhook/{store}` | Уведомления магазинов |
| `POST /ai/ask` | Вопрос наставнику |
| `/admin/...` | Контент, переводы, пользователи |

Правило: **результат лаб и тестов считается на клиенте** (симуляция там), сервер принимает итог через `/sync/events`, проверяет согласованность (версии, время, повторы) и начисляет XP. Для пробных экзаменов правильные ответы на клиент не отдаются до завершения попытки — проверка на сервере.

# 9. Этапы и критерии приёмки

| Этап | Состав | Готово, когда |
|---|---|---|
| 0. Прототип (срез) | netsim: Ethernet, ARP, IPv4, ICMP; схема с анимацией, шаги вперёд/назад, лестница, инспектор, коды причин; 1 сценарий ping через маршрутизатор | 60 fps на среднем Android, понятно без пояснений 5 из 5 тестовых пользователей |
| 1. MVP | Бэкенд (auth, контент, прогресс, синхронизация); онбординг, путь, уроки; 10–12 сценариев; тренажёр подсетей; карточки; тесты; справочник; трек «Основы» (≈30 уроков); ru | публикация в App Store и Google Play, офлайн-режим, crash-free ≥ 99,5 % |
| 2. Практика | CLI (IOS-синтаксис, ≈100 команд); лабы (≈20); 802.1Q, DHCP, DNS, TCP, статика, L3; подписка и оплата | все лабы проходят прогон эталона; оплата в обоих магазинах |
| 3. CCNA | STP, LACP, NAT, ACL, OSPF, IPv6, HSRP/VRRP; трек CCNA v2.0 полностью; пробный экзамен; ИИ-наставник; uz | покрытие всех пунктов программы v2.0 |
| 4. Расширение | Песочница на планшете/вебе, pcap, MikroTik-синтаксис и трек MTCNA, en, группы для учебных центров | — |

# 10. Риски

| Риск | Мера |
|---|---|
| Эмулятор сложнее, чем кажется | Начинать со среза; протоколы по этапам; золотые трассы |
| Производительность анимации на слабых Android | Прототип на реальном слабом устройстве до MVP |
| Неудобство CLI на телефоне | Панель клавиш, подсказки, короткие задания |
| Объём контента (уроки, лабы, вопросы) | Шаблоны, редактор, прогон эталонов, план по неделям |
| Ошибки в фактах | Ревью контента вторым автором, ссылки на RFC/стандарты |
| Права и товарные знаки | Свой контент, без логотипов, дисклеймер |
| Правила магазинов (оплата, удаление аккаунта) | Заложено в требования с MVP |
| Стоимость ИИ | Лимиты по тарифу, учёт токенов, кеш ответов |
| Безопасность сервера | Без пользовательских сред на сервере, секреты в env, бэкапы |

# 11. Открытые вопросы
1. Бренд (логотип, цвета, домен). Название решено: Cryven.
2. Подтвердить допущения из п. 1.6 (отдельное приложение, бэкенд, языки, монетизация).
3. Цены подписки и состав бесплатного тарифа.
4. Кто пишет контент: своя команда авторов, приглашённые инженеры или смешанно; процесс ревью.
5. Нужна ли веб-версия на старте или с этапа 4.
6. Вход: обязательна ли регистрация до первого урока (влияет на конверсию).
7. Нужна ли интеграция с Edulab (единый аккаунт, групповые лицензии через учебные центры).
