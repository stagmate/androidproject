"""Manual city -> state map for CPCB bulletin cities whose names do not match a district name."""
CITY_STATE = {
    'Karnataka': ['Bengaluru', 'Chikkaballapur', 'Hubballi', 'Mysuru', 'Kalaburagi', 'Yadgir', 'Ramanagara', 'Chikkamagaluru', 'Vijayapura', 'Madikeri', 'Shivamogga', 'Chamarajanagar', 'Mangalore', 'Tumakuru', 'Karwar'],
    'Maharashtra': ['Navi Mumbai', 'Mumbai', 'Aurangabad (Maharashtra)', 'Kalyan', 'Badlapur', 'Belapur', 'Ulhasnagar', 'Mahad', 'Pimpri-Chinchwad', 'Bhiwandi', 'Virar', 'Malegaon', 'Boisar', 'Mira-Bhayandar'],
    'Haryana': ['Gurugram', 'Bahadurgarh', 'Ballabgarh', 'Manesar', 'Palwal', 'Mandikhera', 'Narnaul', 'Dharuhera', 'Charkhi Dadri', 'Panchgaon'],
    'Gujarat': ['Ahmedabad', 'Vatva', 'Ankleshwar', 'Vapi', 'Nandesari'],
    'West Bengal': ['Howrah', 'Haldia', 'Asansol', 'Siliguri', 'Durgapur', 'Barrackpore'],
    'Uttar Pradesh': ['Noida', 'Greater Noida', 'Hapur', 'Khurja', 'Prayagraj', 'Vrindavan', 'Loni_Dehat', 'Loni_Ghaziabad'],
    'Andhra Pradesh': ['Tirupati', 'Rajamahendravaram', 'Amaravati', 'Vijayawada', 'Kadapa', 'Tirumala'],
    'Madhya Pradesh': ['Pithampur', 'Mandideep', 'Singrauli', 'Maihar'],
    'Punjab': ['Mandi Gobindgarh', 'Khanna'],
    'Rajasthan': ['Bhiwadi', 'Chittorgarh', 'Dholpur', 'Jalore'],
    'Assam': ['Guwahati', 'Silchar'],
    'Odisha': ['Talcher', 'Brajrajnagar', 'Rourkela', 'Baripada', 'Bileipada', 'Rairangpur', 'Tensa', 'Suakati', 'Bhubaneswar', 'Balasore', 'Barbil', 'Byasanagar'],
    'Bihar': ['Hajipur', 'Motihari', 'Chhapra', 'Sasaram', 'Arrah', 'Bettiah', 'Bihar Sharif', 'Rajgir', 'Aurangabad (Bihar)', 'Manguraha'],
    'Kerala': ['Eloor', 'Kochi'],
    'Tripura': ['Agartala'],
    'Meghalaya': ['Shillong', 'Byrnihat'],
    'Tamil Nadu': ['Gummidipoondi', 'Tirupur', 'Ooty', 'Palkalaiperur', 'Kanchipuram', 'Chengalpattu', 'Hosur', 'Tirunelveli', 'Tiruchirappalli', 'Ranipet', 'Perundurai'],
    'Himachal Pradesh': ['Baddi'],
    'Chhattisgarh': ['Bhilai', 'Kunjemura', 'Chhal', 'Tumidih', 'Milupara'],
    'Jharkhand': ['Jorapokhar', 'Pathardih'],
    'Sikkim': ['Gangtok'],
    'Uttarakhand': ['Rishikesh', 'Kashipur'],
    'Manipur': ['Imphal'],
    'Arunachal Pradesh': ['Naharlagun'],
    'Andaman and Nicobar Islands': ['Sri Vijaya Puram'],
    'Jammu and Kashmir': ['Pampore'],
    'Ladakh': [],
}

def city_state_map():
    return {c: st for st, cs in CITY_STATE.items() for c in cs}

_EXTRA = {'Maharashtra': ['Ambernath', 'Dombivli'], 'Uttar Pradesh': ['Anpara', 'Baraut', 'Fatehpur Sikri', 'Gajraula', 'Modinagar', 'Shamli', 'Khora'], 'Assam': ['Byrnihat (Assam)'], 'Meghalaya': ['Byrnihat (Meghalaya)'], 'Andhra Pradesh': ['Eluru', 'Kakinada', 'Machilipatnam'], 'Rajasthan': ['Khairthal'], 'Ladakh': ['Leh'], 'Gujarat': ['Mehsana'], 'Odisha': ['Paradeep']}
for _st, _cs in _EXTRA.items():
    CITY_STATE.setdefault(_st, []).extend(_cs)
