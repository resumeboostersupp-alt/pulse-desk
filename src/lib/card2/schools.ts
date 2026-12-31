// card2 (register 2026-12-31-card2-names-matched): the fixed table of men's college names. Each school with the ways Kalshi, Polymarket
// and lists of games write it, then its nickname. Built from what the repository already held: bp15's hand-written list, the other
// names of algo13 and algo25 (outside/college-hoops.ts), the names on the stored listing of 31 December 2026, and common short
// forms. It is no bookmaker's list; the status route says which names of a live list are not in it. A name is looked up WHOLE:
// the school alone, or the school with its nickname. Anything else, or a name two schools share, is not known. Pure.
const TABLE = `Abilene Christian=Wildcats|Air Force=Falcons|Akron=Zips|Alabama=Crimson Tide|Alabama A&M=Bulldogs|Alabama State=Hornets|Albany,UAlbany,University at Albany=Great Danes|Alcorn State=Braves|
American,American University=Eagles|Appalachian State,App State=Mountaineers|Arizona=Wildcats|Arizona State=Sun Devils|Arkansas=Razorbacks|Arkansas State=Red Wolves|Arkansas-Pine Bluff=Golden Lions|
Army,Army West Point=Black Knights|Auburn=Tigers|Austin Peay=Governors|Ball State=Cardinals|Baylor=Bears|Bellarmine=Knights|Belmont=Bruins|Bethune-Cookman=Wildcats|Binghamton=Bearcats|
Boise State=Broncos|Boston College=Eagles|Boston University,Boston Univ.,Boston U=Terriers|Bowling Green=Falcons|Bradley=Braves|Brown=Bears|Bryant=Bulldogs|Bucknell=Bison|Buffalo=Bulls|Butler=Bulldogs|
BYU,Brigham Young=Cougars|Cal Poly=Mustangs|Cal State Bakersfield,CSU Bakersfield=Roadrunners|Cal State Fullerton,CSU Fullerton=Titans|Cal State Northridge,CSUN=Matadors|California,Cal=Golden Bears|
California Baptist,Cal Baptist=Lancers|Campbell=Fighting Camels/Camels|Canisius=Golden Griffins/Griffins|Central Arkansas=Bears|Central Connecticut,Central Connecticut State,CCSU=Blue Devils|
Central Michigan=Chippewas|Charleston,College of Charleston=Cougars|Charleston Southern=Buccaneers|Charlotte=49ers|Chattanooga=Mocs|Chicago State=Cougars|Cincinnati=Bearcats|Clemson=Tigers|
Cleveland State=Vikings|Coastal Carolina=Chanticleers|Colgate=Raiders|Colorado=Buffaloes|Colorado State=Rams|Columbia=Lions|Coppin State=Eagles|Cornell=Big Red|Creighton=Bluejays|Dartmouth=Big Green|
Davidson=Wildcats|Dayton=Flyers|Delaware=Blue Hens|Delaware State=Hornets|Denver=Pioneers|DePaul=Blue Demons|Detroit Mercy,Detroit=Titans|Drake=Bulldogs|Drexel=Dragons|Duke=Blue Devils|Duquesne=Dukes|
East Carolina=Pirates|East Tennessee State=Buccaneers|East Texas A&M,Texas A&M-Commerce=Lions|Eastern Illinois=Panthers|Eastern Kentucky,EKU=Colonels|Eastern Michigan=Eagles|Eastern Washington=Eagles|
Elon=Phoenix|Evansville=Purple Aces/Aces|Fairfield=Stags|Fairleigh Dickinson,FDU=Knights|FIU,Florida International,Florida Int'l=Panthers/Golden Panthers|Florida=Gators|Florida A&M=Rattlers|
Florida Atlantic,FAU=Owls|Florida Gulf Coast,FGCU=Eagles|Florida State=Seminoles|Fordham=Rams|Fresno State=Bulldogs|Furman=Paladins|Gardner-Webb=Bulldogs|George Mason=Patriots|
George Washington,GW=Revolutionaries/Colonials|Georgetown=Hoyas|Georgia=Bulldogs|Georgia Southern=Eagles|Georgia State=Panthers|Georgia Tech=Yellow Jackets|Gonzaga=Bulldogs|
Grambling State,Grambling=Tigers|Grand Canyon=Lopes/Antelopes|Green Bay=Phoenix|Hampton=Pirates|Harvard=Crimson|Hawaii=Rainbow Warriors/Warriors|High Point=Panthers|Hofstra=Pride|Holy Cross=Crusaders|
Houston=Cougars|Houston Christian,Houston Baptist=Huskies|Howard=Bison|Idaho=Vandals|Idaho State=Bengals|Illinois=Fighting Illini|Illinois State=Redbirds|Incarnate Word=Cardinals|Indiana=Hoosiers|
Indiana State=Sycamores|Iona=Gaels|Iowa=Hawkeyes|Iowa State=Cyclones|IU Indianapolis,IU Indy,IUPUI=Jaguars|Jackson State=Tigers|Jacksonville=Dolphins|Jacksonville State=Gamecocks|James Madison=Dukes|
Kansas=Jayhawks|Kansas City,UMKC,Missouri Kansas City=Roos/Kangaroos|Kansas State=Wildcats|Kennesaw State=Owls|Kent State=Golden Flashes|Kentucky=Wildcats|La Salle=Explorers|Lafayette=Leopards|
Lamar=Cardinals|Le Moyne=Dolphins|Lehigh=Mountain Hawks|Liberty=Flames|Lindenwood=Lions|Lipscomb=Bisons|Little Rock,Arkansas Little Rock,UALR=Trojans|LIU,Long Island University,Long Island=Sharks|
Long Beach State,CSU Long Beach,Cal State Long Beach=Beach/49ers|Longwood=Lancers|Louisiana,Louisiana Lafayette,UL Lafayette=Ragin' Cajuns/Cajuns|Louisiana Monroe,UL Monroe,ULM=Warhawks|
Louisiana Tech=Bulldogs|Louisville=Cardinals|Loyola Chicago,Loyola IL,Loyola (Chi)=Ramblers|Loyola Maryland,Loyola MD=Greyhounds|Loyola Marymount=Lions|LSU,Louisiana State=Tigers|Maine=Black Bears|
Manhattan=Jaspers|Marist=Red Foxes|Marquette=Golden Eagles|Marshall=Thundering Herd|Maryland=Terrapins|Maryland Eastern Shore,UMES=Hawks|Massachusetts,UMass=Minutemen|McNeese,McNeese St.=Cowboys|
Memphis=Tigers|Mercer=Bears|Mercyhurst=Lakers|Merrimack=Warriors|Miami,Miami FL,Miami Florida=Hurricanes|Miami (OH),Miami Ohio=RedHawks|Michigan=Wolverines|Michigan State=Spartans|
Middle Tennessee,Middle Tennessee State=Blue Raiders|Milwaukee=Panthers|Minnesota=Golden Gophers|Mississippi State=Bulldogs|Mississippi Valley State,Miss Valley St=Delta Devils|Missouri=Tigers|
Missouri State=Bears|Monmouth=Hawks|Montana=Grizzlies|Montana State=Bobcats|Morehead State=Eagles|Morgan State=Bears|Mount St. Mary's,Mt. St. Mary's,Mount Saint Mary's=Mountaineers|Murray State=Racers|
Navy=Midshipmen|NC State,North Carolina State=Wolfpack|Nebraska=Cornhuskers/Huskers|Nevada=Wolf Pack|New Hampshire=Wildcats|New Haven=Chargers|New Mexico=Lobos|New Mexico State=Aggies|
New Orleans=Privateers|Niagara=Purple Eagles|Nicholls,Nicholls St.=Colonels|NJIT=Highlanders|Norfolk State=Spartans|North Alabama=Lions|North Carolina,UNC=Tar Heels|North Carolina A&T,NC A&T=Aggies|
North Carolina Central,NC Central=Eagles|North Dakota=Fighting Hawks|North Dakota State=Bison|North Florida=Ospreys|North Texas=Mean Green|Northeastern=Huskies|Northern Arizona=Lumberjacks|
Northern Colorado,N Colorado=Bears|Northern Illinois=Huskies|Northern Iowa=Panthers|Northern Kentucky,NKU=Norse|Northwestern=Wildcats|Northwestern State=Demons|Notre Dame=Fighting Irish|
Oakland=Golden Grizzlies|Ohio=Bobcats|Ohio State=Buckeyes|Oklahoma=Sooners|Oklahoma State=Cowboys|Old Dominion=Monarchs|Ole Miss,Mississippi=Rebels|Omaha,Nebraska Omaha=Mavericks|
Oral Roberts=Golden Eagles|Oregon=Ducks|Oregon State=Beavers|Pacific=Tigers|Penn State=Nittany Lions|Pennsylvania,Penn,UPenn=Quakers|Pepperdine=Waves|Pittsburgh,Pitt=Panthers|Portland=Pilots|
Portland State=Vikings|Prairie View A&M,Prairie View=Panthers|Presbyterian=Blue Hose|Princeton=Tigers|Providence=Friars|Purdue=Boilermakers|Purdue Fort Wayne,Fort Wayne,IPFW=Mastodons|
Queens,Queens University,Queens (NC)=Royals|Quinnipiac=Bobcats|Radford=Highlanders|Rhode Island=Rams|Rice=Owls|Richmond=Spiders|Rider=Broncs|Robert Morris=Colonials|Rutgers=Scarlet Knights|
Sacramento State,Sac State,CSU Sacramento=Hornets|Sacred Heart=Pioneers|Saint Francis,Saint Francis (PA)=Red Flash|Saint Joseph's=Hawks|Saint Louis=Billikens|Saint Mary's=Gaels|Saint Peter's=Peacocks|
Sam Houston,Sam Houston St.=Bearkats|Samford=Bulldogs|San Diego=Toreros|San Diego State=Aztecs|San Francisco=Dons|San Jose State=Spartans|Santa Clara=Broncos|SE Louisiana,Southeastern Louisiana=Lions|
Seattle,Seattle U,Seattle University=Redhawks|Seton Hall=Pirates|Siena=Saints|SIU Edwardsville,SIUE,Southern Illinois Edwardsville=Cougars|SMU,Southern Methodist=Mustangs|South Alabama=Jaguars|
South Carolina=Gamecocks|South Carolina State=Bulldogs|South Carolina Upstate,USC Upstate=Spartans|South Dakota=Coyotes|South Dakota State=Jackrabbits|South Florida=Bulls|
Southeast Missouri State,Southeast Missouri,SEMO,SE Missouri St=Redhawks|Southern,Southern University,Southern U=Jaguars|Southern Illinois=Salukis|Southern Indiana=Screaming Eagles|
Southern Miss,Southern Mississippi=Golden Eagles|Southern Utah=Thunderbirds|St. Bonaventure=Bonnies|St. John's=Red Storm|St. Thomas,St. Thomas (MN),St. Thomas (Minn.)=Tommies|Stanford=Cardinal|
Stephen F. Austin,Stephen F. Austin State,SFA=Lumberjacks|Stetson=Hatters|Stonehill=Skyhawks|Stony Brook=Seawolves|Syracuse=Orange|Tarleton State,Tarleton=Texans|TCU,Texas Christian=Horned Frogs|
Temple=Owls|Tennessee=Volunteers|Tennessee State=Tigers|Tennessee Tech=Golden Eagles|Texas=Longhorns|Texas A&M=Aggies|Texas A&M-Corpus Christi,Texas A&M Corpus Chris,Texas A&M-CC=Islanders|
Texas Southern=Tigers|Texas State=Bobcats|Texas Tech=Red Raiders|The Citadel,Citadel=Bulldogs|Toledo=Rockets|Towson=Tigers|Troy=Trojans|Tulane=Green Wave|Tulsa=Golden Hurricane|
UAB,Alabama Birmingham=Blazers|UC Davis=Aggies|UC Irvine=Anteaters|UC Riverside=Highlanders|UC San Diego,UCSD=Tritons|UC Santa Barbara,UCSB=Gauchos|UCF,Central Florida=Knights/Golden Knights|
UCLA=Bruins|UConn,Connecticut=Huskies|UIC,Illinois Chicago=Flames|UMass Lowell,Massachusetts Lowell=River Hawks|UMBC,Maryland Baltimore County=Retrievers|UNC Asheville,UNCA=Bulldogs|
UNC Greensboro,UNCG=Spartans|UNC Wilmington,UNCW=Seahawks|UNLV,Nevada Las Vegas=Rebels|USC,Southern California=Trojans|UT Arlington,Texas Arlington,UTA=Mavericks|
UT Martin,Tennessee Martin,Tenn-Martin=Skyhawks|UT Rio Grande Valley,Texas Rio Grande Valley,UTRGV=Vaqueros|Utah=Utes|Utah State=Aggies|Utah Tech,Dixie State=Trailblazers|Utah Valley=Wolverines|
UTEP,Texas El Paso=Miners|UTSA,Texas San Antonio=Roadrunners|Valparaiso=Beacons/Crusaders|Vanderbilt=Commodores|VCU,Virginia Commonwealth=Rams|Vermont=Catamounts|Villanova=Wildcats|Virginia=Cavaliers|
Virginia Tech=Hokies|VMI,Virginia Military=Keydets|Wagner=Seahawks|Wake Forest=Demon Deacons|Washington=Huskies|Washington State=Cougars|Weber State=Wildcats|West Georgia=Wolves|
West Virginia=Mountaineers|Western Carolina=Catamounts|Western Illinois=Leathernecks|Western Kentucky,WKU=Hilltoppers|Western Michigan=Broncos|Wichita State=Shockers|William & Mary=Tribe|
Winthrop=Eagles|Wisconsin=Badgers|Wofford=Terriers|Wright State=Raiders|Wyoming=Cowboys|Xavier=Musketeers|Yale=Bulldogs|Youngstown State=Penguins`;

export const comparable = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`.]/g, "").toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim()
  // "St." at the start is Saint, later on State.
  .split(" ").filter((w) => w && w !== "and").map((w, i) => (w === "st" ? (i ? "state" : "saint") : w)).join(" ");

export const SCHOOLS: ReadonlyArray<{ school: string; names: string[]; nicknames: string[] }> = TABLE.replace(/\n/g, "").split("|").map((r) => {
  const [names, nicks] = r.split("=").map((x, i) => x.split(i ? "/" : ","));
  return { school: names[0], names, nicknames: nicks };
});
/** Every way to write a school, to its one name; a way that two schools share is left out. */
const BY = new Map<string, string | null>();
for (const s of SCHOOLS) for (const n of s.names) for (const way of [n, ...s.nicknames.map((k) => `${n} ${k}`)]) {
  const k = comparable(way), had = BY.get(k);
  BY.set(k, had === undefined || had === s.school ? s.school : null);
}
export const WAYS = BY.size;
export const schoolIn = (name: string): string | null => BY.get(comparable(name.replace(/\s*\(W\)\s*$/i, ""))) ?? null;
/** One made-up word a school, so that no reader of names downstream can take a part of one school for another. */
export const oneWord = (school: string): string => `Q${comparable(school).replace(/ /g, "")}`;
