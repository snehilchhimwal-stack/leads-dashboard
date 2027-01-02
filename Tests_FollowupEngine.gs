/**
 * Tests: FollowupEngine.gs — comment classification, Suggested Follow-up
 * text, and the modifier layer. Run runFollowupEngineTestsNow() from the
 * function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function runFollowupEngineTests_() {
  TestEnv_setUp_('Tests_FollowupEngine', null);
  try {
    const now = new Date('2026-08-17T14:00:00+05:30');

    // ---- inferOutcomeGs_: representative outcomes + typo tolerance ----
    TestAssertEqual_(inferOutcomeGs_('Switch off'), 'Switched Off', 'inferOutcomeGs_: "Switch off" -> Switched Off');
    TestAssertEqual_(inferOutcomeGs_('swtch off'), 'Switched Off', 'inferOutcomeGs_: typo "swtch off" still resolves to Switched Off (edit-distance tolerance)');
    TestAssertEqual_(inferOutcomeGs_('Ringing'), 'Ringing / RNR', 'inferOutcomeGs_: bare "Ringing" resolves via its own test() rule');
    TestAssertEqual_(inferOutcomeGs_('Not interested in the project'), 'Not Interested', 'inferOutcomeGs_: "not interested" signal match');
    TestAssertEqual_(inferOutcomeGs_('Budget is too high for them'), 'Budget Concern', 'inferOutcomeGs_: "too high" budget signal match');
    TestAssertEqual_(inferOutcomeGs_('Client wants callback tomorrow'), 'DNP', 'inferOutcomeGs_: "callback" signal match');
    TestAssertEqual_(inferOutcomeGs_('cx brother did inquire he is out need to call thurday'), 'DNP', 'inferOutcomeGs_ 2026-12-16: cx brother did inquire he is out need to call thurday');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] cx brother did inquire he is out need to call thurday'), 'DNP', 'inferOutcomeGs_ 2026-12-16: [Call Connected] cx brother did inquire he is out need to call thurday');
    TestAssertEqual_(inferOutcomeGs_('Just needed the brochure, has no plans to invest or buy a property.'), 'Not Interested', 'inferOutcomeGs_ 2026-12-16: Just needed the brochure, has no plans to invest or buy a property.');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] cx is looking in malad west she disc the call need to give callback'), 'DNP', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] cx is looking in malad west she disc the call need to give callback');
    TestAssertEqual_(inferOutcomeGs_('cx is looking for investment asked for rera he said connect me after you receive the rera'), 'DNP', 'inferOutcomeGs_ 2026-12-16 17:00: cx is looking for investment asked for rera he said connect me after you receive the rera');
    TestAssertEqual_(inferOutcomeGs_('cx said i m in office drop me details'), 'Interested', 'inferOutcomeGs_ 2026-12-16 17:00: cx said i m in office drop me details');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Over normal call us out of incoming fascility, what\'s app shared and connected over voice call shared details'), 'Details Shared', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Over normal call us out of incoming fascility, what\'s app shared and connected over voice call shared details');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Said already done and hanged up call'), 'Booked Elsewhere', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Said already done and hanged up call');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said not interested and he declined the call'), 'Not Interested', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Client said not interested and he declined the call');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client told he is in office asked to connect evening'), 'DNP', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Client told he is in office asked to connect evening');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said he is busy and he will get back, and asked for project details. Details shared in WhatsApp.'), 'Details Shared', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Client said he is busy and he will get back, and asked for project details. Details shared in WhatsApp.');
    TestAssertEqual_(inferOutcomeGs_('Said send broucher first then discuss further.'), 'Interested', 'inferOutcomeGs_ 2026-12-16 17:00: Said send broucher first then discuss further.');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] call given from SM she said we have final somewhere then disconnected'), 'Booked Elsewhere', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] call given from SM she said we have final somewhere then disconnected');
    TestAssertEqual_(inferOutcomeGs_('Client will going to come at Sunday,,,, last Sunday he said but didn\'t come'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-16 17:00: Client will going to come at Sunday,,,, last Sunday he said but didn\'t come');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said she is nit looking for property'), 'Not Interested', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] Client said she is nit looking for property');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] call done from sim already visited the project said as per location price is too high ask for requriment said busy'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-16 17:00: [Call Connected] call done from sim already visited the project said as per location price is too high ask for requriment said busy');
    TestAssertEqual_(inferOutcomeGs_('[Ringing] Not answering the call details shared in whatsapp'), 'RNR', 'inferOutcomeGs_ 2026-12-16 17:00: [Ringing] Not answering the call details shared in whatsapp');
    TestAssertEqual_(inferOutcomeGs_('cx answer and hung up on the spot call again ringing'), 'Call Declined', 'inferOutcomeGs_ 2026-12-16 17:00: cx answer and hung up on the spot call again ringing');
    TestAssertEqual_(inferOutcomeGs_('not looking at this location, call later'), 'Not Interested', 'inferOutcomeGs_ 2026-12-16 17:00: not looking at this location, call later');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Looking for N/A plots.'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-17 N/A: [Call Connected] Looking for N/A plots.');
    TestAssertEqual_(inferOutcomeGs_('Looking for plots in Hinjewadi'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-17 N/A: Looking for plots in Hinjewadi');
    TestAssertEqual_(inferOutcomeGs_('looking for flats'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-17 N/A: looking for flats');
    TestAssertEqual_(inferOutcomeGs_('looking for NA land'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-17 N/A: looking for NA land');
    TestAssertEqual_(inferOutcomeGs_('N/A'), 'RNR', 'inferOutcomeGs_ 2026-12-17 N/A: N/A');
    TestAssertEqual_(inferOutcomeGs_('client N/A'), 'RNR', 'inferOutcomeGs_ 2026-12-17 N/A: client N/A');
    TestAssertEqual_(inferOutcomeGs_('Not available'), 'RNR', 'inferOutcomeGs_ 2026-12-17 N/A: Not available');
    TestAssertEqual_(inferOutcomeGs_('customer not available today'), 'RNR', 'inferOutcomeGs_ 2026-12-17 N/A: customer not available today');
    TestAssertEqual_(inferOutcomeGs_('na'), 'RNR', 'inferOutcomeGs_ 2026-12-17 N/A: na');
    TestAssertEqual_(inferOutcomeGs_('not available, call tomorrow'), 'DNP', 'inferOutcomeGs_ 2026-12-17 N/A: not available, call tomorrow');
    TestAssertEqual_(inferOutcomeGs_('2bhk not available in budget'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-17 N/A: 2bhk not available in budget');
    TestAssertEqual_(inferOutcomeGs_('not available on whatsapp'), 'WhatsApp Unavailable', 'inferOutcomeGs_ 2026-12-17 N/A: not available on whatsapp');
    TestAssertEqual_(inferOutcomeGs_('incoming not available'), 'Switched Off', 'inferOutcomeGs_ 2026-12-17 N/A: incoming not available');
    TestAssertEqual_(inferOutcomeGs_('interested but not available for visit this week'), 'Interested', 'inferOutcomeGs_ 2026-12-17 N/A: interested but not available for visit this week');
    TestAssertEqual_(inferOutcomeGs_('Client said he haven\'t enquired'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-17 17:00: Client said he haven\'t enquired');
    TestAssertEqual_(inferOutcomeGs_('client said not enquired'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-17 17:00: client said not enquired');
    TestAssertEqual_(inferOutcomeGs_('he didnt enquire'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-17 17:00: he didnt enquire');
    TestAssertEqual_(inferOutcomeGs_('never inquired'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-17 17:00: never inquired');
    TestAssertEqual_(inferOutcomeGs_('Call connected said just want to download the brochure'), 'Brochure Only', 'inferOutcomeGs_ 2026-12-17 17:00: Call connected said just want to download the brochure');
    TestAssertEqual_(inferOutcomeGs_('only downloaded brochure'), 'Brochure Only', 'inferOutcomeGs_ 2026-12-17 17:00: only downloaded brochure');
    TestAssertEqual_(inferOutcomeGs_('Waiting for Rera'), 'Waiting for RERA / Approval', 'inferOutcomeGs_ 2026-12-17 17:00: Waiting for Rera');
    TestAssertEqual_(inferOutcomeGs_('waiting for the project approval'), 'Waiting for RERA / Approval', 'inferOutcomeGs_ 2026-12-17 17:00: waiting for the project approval');
    TestAssertEqual_(inferOutcomeGs_('waiting for your call'), 'Update', 'inferOutcomeGs_ 2026-12-17 17:00: waiting for your call');
    ['Brochure Only', 'Waiting for RERA / Approval'].forEach(function (o) { TestAssert_(!!HISTORY_CONV_ACTION_GS_[o] && !!HISTORY_CONV_PHRASE_GS_[o] && !!FOLLOWUP_SUGGESTIONS_GS_[o], 'new outcome has advice, phrase and suggestion: ' + o); });
    TestAssertContains_(HISTORY_CONV_ACTION_GS_['Brochure Only'], 'site visit', 'Brochure Only advice pitches the visit');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Cl said mujhe MHADA mai flat laga hai uske inquiry karne hai'), 'Government Housing Enquiry (Out of Scope)', 'inferOutcomeGs_ 2026-12-18 10:00: MHADA flat enquiry');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said he will only get back'), 'Considering', 'inferOutcomeGs_ 2026-12-18 17:00: will only get back');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said he will only call and get back'), 'Considering', 'inferOutcomeGs_ 2026-12-18 17:00: will only call and get back');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client discussed the appointment with her husband but is currently not planning any visit. They are not actively exploring properties at the moment. She will connect with us directly if any requirement arises.'), 'Not Interested', 'inferOutcomeGs_ 2026-12-18 17:00: not planning any visit / not actively exploring');
    TestAssertEqual_(inferOutcomeGs_("[Call Connected] Number share with west team he's looking plot at hinjewadi side"), 'Needs Cross-Team Routing', 'inferOutcomeGs_ 2026-12-18 17:00: number shared with another team');
    TestAssertEqual_(inferOutcomeGs_('[Invalid No] Not constable'), 'Switched Off', 'inferOutcomeGs_ 2026-12-18 17:00: not constable typo');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] She said I am not looking for any property please delete my contact number'), 'Do Not Disturb', 'inferOutcomeGs_ 2026-12-18 17:00: delete my contact number');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client will get back after discussing with family'), 'Considering', 'inferOutcomeGs_ 2026-12-18 17:00: plain will get back unchanged');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Cx mom told to text in wps his son will reply not discussed anything'), 'Family Member Answered', 'inferOutcomeGs_ 2026-12-19 10:00: mom answered, text on WhatsApp');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Father answered, asked to message him on WhatsApp'), 'Family Member Answered', 'inferOutcomeGs_ 2026-12-19 10:00: father answered');
    TestAssert_(inferOutcomeGs_('[Call Connected] Customer said his son will decide') !== 'Family Member Answered', 'inferOutcomeGs_ 2026-12-19 10:00: son will decide is not family answered');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Inquired for pwc dhanori'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-19 10:00: inquired for a project');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] He said hold for this month'), 'Considering', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): hold for this month');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] There is a csop and her plan is on hold as he is not having any idea how much is she getting or willing to spend.'), 'Considering', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): plan is on hold');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] need within 10k persft near bannerugatta'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): need + rate per sq ft');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] cl siad mai nahi dekh raha hu koi propety'), 'Not Interested', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): Hinglish not looking at any property');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] koi property nahi dekh rahe abhi'), 'Not Interested', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): Hinglish reversed');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] When connected he is saying to call afterwards.'), 'DNP', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): call afterwards');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] He is busy so told to call afterwards'), 'DNP', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): busy, told to call afterwards');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] spoke to third person'), 'Family Member Answered', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): spoke to third person');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Gave open call but said just exploring, no plan for property now'), 'Not Interested', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): just exploring + no plan now');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Said just exploring, not fixed yet for property'), 'Considering', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): just exploring, not fixed yet');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] She is LIC agent  right in Ayodhya coming in next month so will call upfrontly'), 'Out of Station', 'inferOutcomeGs_ 2026-12-22 (22 Dec 17:00): coming next month');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Disscution on WhatsApp'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: [Call Connected] Disscution on WhatsApp');
    TestAssertEqual_(inferOutcomeGs_('Discussed on whatsapp'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: Discussed on whatsapp');
    TestAssertEqual_(inferOutcomeGs_('discusion done on wp'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: discusion done on wp');
    TestAssertEqual_(inferOutcomeGs_('chatted with client on Whats app'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: chatted with client on Whats app');
    TestAssertEqual_(inferOutcomeGs_('talked over WhatsApp'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: talked over WhatsApp');
    TestAssertEqual_(inferOutcomeGs_('spoke to him on wa'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: spoke to him on wa');
    TestAssertEqual_(inferOutcomeGs_('WhatsApp discussion'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: WhatsApp discussion');
    TestAssertEqual_(inferOutcomeGs_('whatsapp chat done'), 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23: whatsapp chat done');
    TestAssert_(inferOutcomeGs_('will discuss on WhatsApp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): will discuss on WhatsApp');
    TestAssert_(inferOutcomeGs_('client will have a discussion on WhatsApp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): client will have a discussion on WhatsApp');
    TestAssert_(inferOutcomeGs_('wants to chat on whatsapp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): wants to chat on whatsapp');
    TestAssert_(inferOutcomeGs_('asked for chat on WhatsApp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): asked for chat on WhatsApp');
    TestAssert_(inferOutcomeGs_('no discussion on WhatsApp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): no discussion on WhatsApp');
    TestAssert_(inferOutcomeGs_('discussion on WhatsApp pending') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): discussion on WhatsApp pending');
    TestAssert_(inferOutcomeGs_('[Call Connected] details shared after discussion on WhatsApp') !== 'Discussed on WhatsApp', 'inferOutcomeGs_ 2026-12-23 (not a discussion that decides): [Call Connected] details shared after discussion on WhatsApp');
    TestAssertEqual_(inferOutcomeGs_('discussed on WhatsApp, not interested'), 'Not Interested', 'inferOutcomeGs_ 2026-12-23 (clearer result wins): discussed on WhatsApp, not interested');
    TestAssertEqual_(inferOutcomeGs_('discussion on whatsapp, site visit on sunday'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-23 (clearer result wins): discussion on whatsapp, site visit on sunday');
    TestAssertEqual_(inferOutcomeGs_('discussed on whatsapp, looking for 2bhk in 1.5cr'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-23 (clearer result wins): discussed on whatsapp, looking for 2bhk in 1.5cr');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client is not in Bangalore'), 'Out of Station', 'inferOutcomeGs_ 2026-12-24: [Call Connected] Client is not in Bangalore');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Said had. A word for shapoorji and doesnt want to entertain more'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-24: [Call Connected] Said had. A word for shapoorji and doesnt want to entertain more');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Said got many calls , doesn\'t wanna entertain'), 'Not Interested', 'inferOutcomeGs_ 2026-12-24: [Call Connected] Said got many calls , doesn\'t wanna entertain');
    TestAssertEqual_(inferOutcomeGs_('नो इट्स राॉंग नंबर'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-24: नो इट्स राॉंग नंबर');
    TestAssertEqual_(inferOutcomeGs_('रॉंग नंबर'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-24: रॉंग नंबर');
    TestAssertEqual_(inferOutcomeGs_('रॉन्ंग नंबर'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-24: रॉन्ंग नंबर');
    TestAssertEqual_(inferOutcomeGs_('not in Pune, not interested'), 'Not Interested', 'inferOutcomeGs_ 2026-12-24: not in Pune, not interested');
    TestAssert_(inferOutcomeGs_('I had a word with him, looking for 2bhk') !== 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-24 (unchanged): I had a word with him, looking for 2bhk');
    TestAssert_(inferOutcomeGs_('Not in network') !== 'Out of Station', 'inferOutcomeGs_ 2026-12-24 (unchanged): Not in network');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said he is discussed with Rajdeep sir'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-28: [Call Connected] Client said he is discussed with Rajdeep sir');
    TestAssertEqual_(inferOutcomeGs_('customer already spoke to Neha madam'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-28: customer already spoke to Neha madam');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Truecaller showing as spam. He is probably looking for job.'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28: [Call Connected] Truecaller showing as spam. He is probably looking for job.');
    TestAssertEqual_(inferOutcomeGs_('job seeker, not a buyer'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28: job seeker, not a buyer');
    TestAssertEqual_(inferOutcomeGs_('he did not enquire'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28: he did not enquire');
    TestAssert_(inferOutcomeGs_('Spoke to Sharma sir, looking for 2bhk') !== 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-28 (not this): Spoke to Sharma sir, looking for 2bhk');
    TestAssert_(inferOutcomeGs_('he discussed with his father sir') !== 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-28 (not this): he discussed with his father sir');
    TestAssert_(inferOutcomeGs_('he will discuss with wife and update') !== 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-28 (not this): he will discuss with wife and update');
    TestAssert_(inferOutcomeGs_('looking for job change, will plan after that') !== 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (not this): looking for job change, will plan after that');
    TestAssert_(inferOutcomeGs_('looking for 2bhk near his job location') !== 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (not this): looking for 2bhk near his job location');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Csop , no funds as of now'), 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop: [Call Connected] Csop , no funds as of now');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] he has a csop'), 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop: [Call Connected] he has a csop');
    TestAssertEqual_(inferOutcomeGs_('it is a csop case, 2bhk in 1.5cr'), 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop: it is a csop case, 2bhk in 1.5cr');
    TestAssertEqual_(inferOutcomeGs_('There is a csop and her plan is on hold'), 'Considering', 'inferOutcomeGs_ 2026-12-28 csop: There is a csop and her plan is on hold');
    TestAssertEqual_(inferOutcomeGs_('csop, not interested now'), 'Not Interested', 'inferOutcomeGs_ 2026-12-28 csop: csop, not interested now');
    TestAssertEqual_(inferOutcomeGs_('csop, site visit on sunday'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-28 csop: csop, site visit on sunday');
    TestAssert_(inferOutcomeGs_('no csop, looking for 2bhk in 1.5cr') !== 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop (not this): no csop, looking for 2bhk in 1.5cr');
    TestAssert_(inferOutcomeGs_('csop done, looking for 2bhk in 1.5cr') !== 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop (not this): csop done, looking for 2bhk in 1.5cr');
    TestAssert_(inferOutcomeGs_('said she wanted to sell her property') !== 'Own Property Sale First', 'inferOutcomeGs_ 2026-12-28 csop (not this): said she wanted to sell her property');
    TestAssert_(!!(FOLLOWUP_SUGGESTIONS_GS_['Own Property Sale First'] && HISTORY_CONV_ACTION_GS_['Own Property Sale First']), 'csop outcome has its advice in both maps');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Inquiry by mistek, she\'s is lawyer she claim someone misuse my number for property inquiry, I don\'t have any inquiry'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (17:00): [Call Connected] Inquiry by mistek, she\'s is lawyer she claim someone misuse my number for property inquiry, I don\'t have any inquiry');
    TestAssertEqual_(inferOutcomeGs_('He mentioned that someone has misused his number'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (17:00): He mentioned that someone has misused his number');
    TestAssertEqual_(inferOutcomeGs_('someone using her number for made inquiry'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (17:00): someone using her number for made inquiry');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] location issue'), 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00): [Call Connected] location issue');
    TestAssertEqual_(inferOutcomeGs_('call done for omkar regency - has location concern'), 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00): call done for omkar regency - has location concern');
    TestAssertEqual_(inferOutcomeGs_('3bhk 1 cr wakad location issue'), 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00): 3bhk 1 cr wakad location issue');
    TestAssertEqual_(inferOutcomeGs_('location issue, not interested'), 'Not Interested', 'inferOutcomeGs_ 2026-12-28 (17:00): location issue, not interested');
    TestAssertEqual_(inferOutcomeGs_('location issue but site visit on sunday'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-28 (17:00): location issue but site visit on sunday');
    TestAssert_(inferOutcomeGs_('no location issue, looking for 2bhk in 1.5cr') !== 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00, not this): no location issue, looking for 2bhk in 1.5cr');
    TestAssert_(inferOutcomeGs_('share location on whatsapp') !== 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00, not this): share location on whatsapp');
    TestAssert_(inferOutcomeGs_('wants to know the location') !== 'Location Not Suitable', 'inferOutcomeGs_ 2026-12-28 (17:00, not this): wants to know the location');
    TestAssert_(inferOutcomeGs_('someone else picked, using her number later') !== 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-28 (17:00, not this): someone else picked, using her number later');
    TestAssert_(!!(FOLLOWUP_SUGGESTIONS_GS_['Location Not Suitable'] && HISTORY_CONV_PHRASE_GS_['Location Not Suitable'] && HISTORY_CONV_ACTION_GS_['Location Not Suitable']), 'location outcome has its advice in every map');
    TestAssertEqual_(inferOutcomeGs_('client refused on a short call'), 'Refused On Short Call', 'short refusal 2026-12-28: outcome');
    TestAssert_(!!(FOLLOWUP_SUGGESTIONS_GS_['Refused On Short Call'] && HISTORY_CONV_PHRASE_GS_['Refused On Short Call'] && HISTORY_CONV_ACTION_GS_['Refused On Short Call']), 'short refusal has its advice in every map');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Expecting lesser price,'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: [Call Connected] Expecting lesser price,');
    TestAssertEqual_(inferOutcomeGs_('Expecting lesser price'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: Expecting lesser price');
    TestAssertEqual_(inferOutcomeGs_('his expectations is low price for Runwal'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: his expectations is low price for Runwal');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Pricing issue'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: [Call Connected] Pricing issue');
    TestAssertEqual_(inferOutcomeGs_('Just Price is concern 75lacs'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: Just Price is concern 75lacs');
    TestAssertEqual_(inferOutcomeGs_('Cx Pricing feel higher connect for other options'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: Cx Pricing feel higher connect for other options');
    TestAssertEqual_(inferOutcomeGs_('client wants lower rate'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: client wants lower rate');
    TestAssertEqual_(inferOutcomeGs_('Suncity pricing is on the higher side'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-29: Suncity pricing is on the higher side');
    TestAssertEqual_(inferOutcomeGs_('not interested, price issue'), 'Not Interested', 'inferOutcomeGs_ 2026-12-29: not interested, price issue');
    TestAssertEqual_(inferOutcomeGs_('price issue but site visit on sunday'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-29: price issue but site visit on sunday');
    TestAssert_(inferOutcomeGs_('said that pricing is not a concern for him') !== 'Budget Concern', 'inferOutcomeGs_ 2026-12-29 (not a price concern): said that pricing is not a concern for him');
    TestAssert_(inferOutcomeGs_('no price issue, will visit') !== 'Budget Concern', 'inferOutcomeGs_ 2026-12-29 (not a price concern): no price issue, will visit');
    TestAssert_(inferOutcomeGs_('asked for the best price') !== 'Budget Concern', 'inferOutcomeGs_ 2026-12-29 (not a price concern): asked for the best price');
    TestAssert_(inferOutcomeGs_('wants price list') !== 'Budget Concern', 'inferOutcomeGs_ 2026-12-29 (not a price concern): wants price list');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Currently at travel call them latter'), 'DNP', 'inferOutcomeGs_ 2026-12-29 (17:00): [Call Connected] Currently at travel call them latter');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Connected by Akash for dhanori location, suggested,pwd boston commercial shop and Other projects details send'), 'Details Shared', 'inferOutcomeGs_ 2026-12-29 (17:00): [Call Connected] Connected by Akash for dhanori location, suggested,pwd boston commercial shop and Other projects details send');
    TestAssert_(inferOutcomeGs_('client asked for details send on whatsapp') !== 'Details Shared', 'inferOutcomeGs_ 2026-12-29 (17:00, not sent): client asked for details send on whatsapp');
    TestAssert_(inferOutcomeGs_('will details send tomorrow') !== 'Details Shared', 'inferOutcomeGs_ 2026-12-29 (17:00, not sent): will details send tomorrow');
    TestAssertEqual_(detectFollowupModifiersGs_('suggested him pristine Amore budget not disclosed and want nearing options only', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 0, 'budget concern clause 2026-12-29: suggested him pristine Amore budget not disclosed and want nearing options only');
    TestAssertEqual_(detectFollowupModifiersGs_('price discussed, not disclosing his budget', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 0, 'budget concern clause 2026-12-29: price discussed, not disclosing his budget');
    TestAssertEqual_(detectFollowupModifiersGs_('he didn\'t share budget', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 0, 'budget concern clause 2026-12-29: he didn\'t share budget');
    TestAssertEqual_(detectFollowupModifiersGs_('budget not disclosed but said it is too expensive', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 1, 'budget concern clause 2026-12-29: budget not disclosed but said it is too expensive');
    TestAssertEqual_(detectFollowupModifiersGs_('not disclosing his budget, price is too high', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 1, 'budget concern clause 2026-12-29: not disclosing his budget, price is too high');
    TestAssertEqual_(detectFollowupModifiersGs_('not in budget', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 1, 'budget concern clause 2026-12-29: not in budget');
    TestAssertEqual_(detectFollowupModifiersGs_('budget is tight', 'Update').filter(function (x) { return x.indexOf('budget concern') !== -1; }).length, 1, 'budget concern clause 2026-12-29: budget is tight');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] he  is only int in Dosti only he bought 3-4 flat in dosti - bt its non cosmo -  i pitch other options bt he denied'), 'No Matching Option', 'inferOutcomeGs_ 2026-12-31: [Call Connected] he  is only int in Dosti only he bought 3-4 flat in dosti - bt its non cosmo -  i pitch other options bt he denied');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client have visited this project yesterday he just layouts he mentioned he is studying as of now'), 'Visit Completed', 'inferOutcomeGs_ 2026-12-31: [Call Connected] Client have visited this project yesterday he just layouts he mentioned he is studying as of now');
    TestAssertEqual_(inferOutcomeGs_('he visited our project last week'), 'Visit Completed', 'inferOutcomeGs_ 2026-12-31: he visited our project last week');
    TestAssertEqual_(inferOutcomeGs_('visited this project, not interested'), 'Not Interested', 'inferOutcomeGs_ 2026-12-31: visited this project, not interested');
    TestAssertEqual_(inferOutcomeGs_('visited this project, price is too high'), 'Budget Concern', 'inferOutcomeGs_ 2026-12-31: visited this project, price is too high');
    TestAssert_(inferOutcomeGs_('client has not visited this project') !== 'Visit Completed', 'inferOutcomeGs_ 2026-12-31: (not this) client has not visited this project');
    TestAssert_(inferOutcomeGs_('haven\'t yet visited our project') !== 'Visit Completed', 'inferOutcomeGs_ 2026-12-31: (not this) haven\'t yet visited our project');
    TestAssert_(inferOutcomeGs_('will pitch other options tomorrow') !== 'No Matching Option', 'inferOutcomeGs_ 2026-12-31: (not this) will pitch other options tomorrow');
    TestAssert_(inferOutcomeGs_('need to pitch other options') !== 'No Matching Option', 'inferOutcomeGs_ 2026-12-31: (not this) need to pitch other options');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] call connected but client said that he\'s living in Mumbai was Just enquired not a plan to invest in pune right now'), 'Not Interested', 'inferOutcomeGs_ 2027-01-02: [Call Connected] call connected but client said that he\'s living in Mumbai was Just enquired not a plan to invest in pune right now');
    TestAssertEqual_(inferOutcomeGs_('client does not have any plan to buy'), 'Not Interested', 'inferOutcomeGs_ 2027-01-02: client does not have any plan to buy');
    TestAssertEqual_(inferOutcomeGs_('dont have plan to invest now'), 'Not Interested', 'inferOutcomeGs_ 2027-01-02: dont have plan to invest now');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: Speaker-1: May I know about your requirement, ma\'am? Speaker-: I don\'t have any questions. I was just browsing. Speaker-1: So may I know what configuration you\'re looking for so I can explain our project? Speaker-: No, no, I was just looking at the project generally.'), 'Considering', 'inferOutcomeGs_ 2027-01-02: Call transcript: Speaker-1: May I know about your requirement, ma\'am? Speaker-: I don\'t have any questions. I was just browsing. Speaker-1: So may I know what configuration you\'re looking for so I can explain our project? Speaker-: No, no, I was just looking at the project generally.');
    TestAssertEqual_(inferOutcomeGs_('she is only browsing'), 'Considering', 'inferOutcomeGs_ 2027-01-02: she is only browsing');
    TestAssertEqual_(inferOutcomeGs_('just browsing, site visit on sunday'), 'Visit Arranged', 'inferOutcomeGs_ 2027-01-02: just browsing, site visit on sunday');
    TestAssert_(inferOutcomeGs_('plan to invest in pune, looking for 2bhk') !== 'Not Interested', 'inferOutcomeGs_ 2027-01-02: (not this) plan to invest in pune, looking for 2bhk');
    TestAssert_(inferOutcomeGs_('are you just browsing or looking for 2bhk') !== 'Considering', 'inferOutcomeGs_ 2027-01-02: (not this) are you just browsing or looking for 2bhk');
    TestAssert_(inferOutcomeGs_('found us while browsing the website, wants 2bhk') !== 'Considering', 'inferOutcomeGs_ 2027-01-02: (not this) found us while browsing the website, wants 2bhk');
    TestAssertEqual_(inferOutcomeGs_('still driving'), 'DNP', 'inferOutcomeGs_ 2027-01-02 (17:00): still driving');
    TestAssertEqual_(inferOutcomeGs_('Client is driving'), 'DNP', 'inferOutcomeGs_ 2027-01-02 (17:00): Client is driving');
    TestAssertEqual_(inferOutcomeGs_('Client said he is driving ask to call back later said already visit tata Orbis'), 'DNP', 'inferOutcomeGs_ 2027-01-02 (17:00): Client said he is driving ask to call back later said already visit tata Orbis');
    TestAssertEqual_(inferOutcomeGs_('was driving but not interested'), 'Not Interested', 'inferOutcomeGs_ 2027-01-02 (17:00): was driving but not interested');
    TestAssertEqual_(inferOutcomeGs_('Speaker-1: ना Speaker-: तुम्ही इन्क्वयरी नाही'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2027-01-02 (17:00): Speaker-1: ना Speaker-: तुम्ही इन्क्वयरी नाही');
    TestAssertEqual_(inferOutcomeGs_('मी इन्क्वायरी केली नाही'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2027-01-02 (17:00): मी इन्क्वायरी केली नाही');
    TestAssert_(inferOutcomeGs_('office is driving distance from the project') !== 'DNP', 'inferOutcomeGs_ 2027-01-02 (17:00): (not this) office is driving distance from the project');
    TestAssert_(inferOutcomeGs_('तुम्ही इन्क्वायरी केली नाही का?') !== 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2027-01-02 (17:00): (not this) तुम्ही इन्क्वायरी केली नाही का?');
    TestAssert_(inferOutcomeGs_('तुम्ही इन्क्वायरी केली आहे') !== 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2027-01-02 (17:00): (not this) तुम्ही इन्क्वायरी केली आहे');
    TestAssertEqual_(historyEntriesGs_('RM One: [Call Connected] Client said he is driving ask to call back later - 2027-01-02 11:16 | RM One: [Call Connected] follow up - 2027-01-02 11:47', '')[1].outcome, 'DNP', 'bare follow up 2027-01-02: a bare follow up keeps the callback');
    TestAssertEqual_(historyEntriesGs_('RM One: [Call Connected] Client said he is driving ask to call back later - 2027-01-02 11:16 | RM One: [Call Connected] follow up - 2027-01-03 11:47', '')[1].outcome, 'Update', 'bare follow up 2027-01-02: not on another day');
    TestAssertEqual_(historyEntriesGs_('RM One: [Call Connected] not interested - 2027-01-02 11:16 | RM One: [Call Connected] follow up - 2027-01-02 11:47', '')[1].outcome, 'Update', 'bare follow up 2027-01-02: not after a reason to stop');
    TestAssertEqual_(historyEntriesGs_('RM One: [Ringing] rnr - 2027-01-02 11:16 | RM One: [Call Connected] follow up - 2027-01-02 11:47', '')[1].outcome, 'Update', 'bare follow up 2027-01-02: not after a no-answer');
    TestAssertEqual_(historyEntriesGs_('RM One: [Call Connected] Client said he is driving ask to call back later - 2027-01-02 11:16 | RM One: [Call Connected] follow up, wants 2 bhk in 1 cr - 2027-01-02 11:47', '')[1].outcome, 'Requirement Noted (No Status)', 'bare follow up 2027-01-02: a worded follow up speaks for itself');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Aaked to connect by 10am'), 'DNP', 'inferOutcomeGs_ 2026-12-30: [Call Connected] Aaked to connect by 10am');
    TestAssertEqual_(inferOutcomeGs_('Speaker-1: sir घर खरीदने के लिए देख रहे हो sir घर। Speaker-: नहीं, गलत phone लगाया है।'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-30 transcript 1');
    TestAssertEqual_(inferOutcomeGs_('Speaker-: तर मग कोणीतरी ना तुमचा नंबर टाकून चुकीची इन्क्वायरी केली आहे Speaker-1: हाँ ठीक है'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-30 transcript 2');
    TestAssertEqual_(inferOutcomeGs_('Speaker-: नहीं नहीं कुछ नहीं हम लोग लिए already हो गए।'), 'Booked Elsewhere', 'inferOutcomeGs_ 2026-12-30 transcript 3');
    TestAssert_(inferOutcomeGs_('आपके लिए already हो गया है') !== 'Booked Elsewhere', 'inferOutcomeGs_ 2026-12-30 transcript (not this) 1');
    TestAssert_(inferOutcomeGs_('मैंने phone लगाया था') !== 'Wrong Number', 'inferOutcomeGs_ 2026-12-30 transcript (not this) 2');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Looking in Punjab'), 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26: [Call Connected] Looking in Punjab');
    TestAssertEqual_(inferOutcomeGs_('Looking property in kolkata, 3BHK under 1CR'), 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26: Looking property in kolkata, 3BHK under 1CR');
    TestAssertEqual_(inferOutcomeGs_('Customer is looking at Patna location'), 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26: Customer is looking at Patna location');
    TestAssertEqual_(inferOutcomeGs_('looking 2bhk in nagpur'), 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26: looking 2bhk in nagpur');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] near hebbal'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-26: [Call Connected] near hebbal');
    TestAssertEqual_(inferOutcomeGs_('Around whitefield.'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-26: Around whitefield.');
    TestAssert_(inferOutcomeGs_('Looking at Nashik road location') !== 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26 (not this): Looking at Nashik road location');
    TestAssert_(inferOutcomeGs_('looking rtmi options near mysore rd') !== 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26 (not this): looking rtmi options near mysore rd');
    TestAssert_(inferOutcomeGs_('Lives in Delhi, looking 2bhk in Thane') !== 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26 (not this): Lives in Delhi, looking 2bhk in Thane');
    TestAssert_(inferOutcomeGs_('He is in Goa now') !== 'Other City (Out of Scope)', 'inferOutcomeGs_ 2026-12-26 (not this): He is in Goa now');
    TestAssert_(inferOutcomeGs_('near office') !== 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-26 (not this): near office');
    TestAssert_(inferOutcomeGs_('around evening') !== 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-26 (not this): around evening');
    TestAssert_(['Other City (Out of Scope)'].every(function (o) { return HISTORY_STOP_GS_[o] && HISTORY_STOP_ACTION_GS_[o] && HISTORY_STOP_PHRASE_GS_[o] && FOLLOWUP_SUGGESTIONS_GS_[o]; }), 'Other City outcome has its advice in every map');
    TestAssert_(inferOutcomeGs_('not in budget') !== 'Out of Station', 'inferOutcomeGs_ 2026-12-24 (unchanged): not in budget');
    TestAssert_(inferOutcomeGs_('He wants to go direct and is not entertaining cp') !== 'Not Interested', 'inferOutcomeGs_ 2026-12-24 (unchanged): He wants to go direct and is not entertaining cp');
    TestAssert_(detectFollowupModifiersUncachedGs_('good morning sir, good evening', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-24: a greeting is not a preferred time');
    TestAssert_(detectFollowupModifiersUncachedGs_('good morning sir, call me in the evening', 'Update').join(' ').indexOf('preferred time of day (evening)') !== -1, 'preferred time 2026-12-24: a real time still counts next to a greeting');
    TestAssert_(detectFollowupModifiersUncachedGs_('yes sir good morning sir. Morning we spoke for this Godrej villa.', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): yes sir good morning sir. Morning we spoke for this Godrej villa.');
    TestAssert_(detectFollowupModifiersUncachedGs_('Morning में मैडम से बात हुई थी।', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): Morning में मैडम से बात हुई थी।');
    TestAssert_(detectFollowupModifiersUncachedGs_('आपने morning में enquiry डाली है', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): आपने morning में enquiry डाली है');
    TestAssert_(detectFollowupModifiersUncachedGs_('we received an inquiry this evening itself', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): we received an inquiry this evening itself');
    TestAssert_(detectFollowupModifiersUncachedGs_('this is the sixth call since morning', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): this is the sixth call since morning');
    TestAssert_(detectFollowupModifiersUncachedGs_('sir अपना discussion हो रहा था morning में।', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): sir अपना discussion हो रहा था morning में।');
    TestAssert_(detectFollowupModifiersUncachedGs_('गुड evening sir', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): गुड evening sir');
    TestAssert_(detectFollowupModifiersUncachedGs_('as we discussed yesterday night sir', 'Update').join(' ').indexOf('preferred time of day') === -1, 'preferred time 2026-12-26 (already happened): as we discussed yesterday night sir');
    TestAssert_(detectFollowupModifiersUncachedGs_('आपने evening में call back करने बोला था ना', 'Update').join(' ').indexOf('preferred time of day (evening)') !== -1, 'preferred time 2026-12-26 (a real request stays): आपने evening में call back करने बोला था ना');
    TestAssert_(detectFollowupModifiersUncachedGs_('morning we spoke. call me in the evening', 'Update').join(' ').indexOf('preferred time of day (evening)') !== -1, 'preferred time 2026-12-26 (a real request stays): morning we spoke. call me in the evening');
    TestAssert_(detectFollowupModifiersUncachedGs_('asked to call back tomorrow morning', 'Update').join(' ').indexOf('preferred time of day (morning)') !== -1, 'preferred time 2026-12-26 (a real request stays): asked to call back tomorrow morning');
    TestAssert_(detectFollowupModifiersUncachedGs_('Evening call back', 'Update').join(' ').indexOf('preferred time of day (evening)') !== -1, 'preferred time 2026-12-26 (a real request stays): Evening call back');
    TestAssert_(detectFollowupModifiersUncachedGs_('spoke to him, connect in the afternoon', 'Update').join(' ').indexOf('preferred time of day (afternoon)') !== -1, 'preferred time 2026-12-26 (a real request stays): spoke to him, connect in the afternoon');
    TestAssert_(detectFollowupModifiersUncachedGs_('will visit on sunday evening', 'Update').join(' ').indexOf('preferred time of day (evening)') !== -1, 'preferred time 2026-12-26 (a real request stays): will visit on sunday evening');
    TestAssert_(detectFollowupModifiersUncachedGs_('कल evening में call किया था. आपने morning में call करने के लिए कहा था', 'Update').join(' ').indexOf('preferred time of day (morning)') !== -1, 'preferred time 2026-12-26 (a real request stays): कल evening में call किया था. आपने morning में call करने के लिए कहा था');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] need some time to decide'), 'Considering', 'inferOutcomeGs_ 2026-12-21 (20 Dec 17:00): need time still Considering');
    TestAssertEqual_(inferOutcomeGs_("[Call Connected] Said might be my daughter enquired She's aged Stay at andheri She will ask 3 daughter who enquired and let me know"), 'Family Member Enquired', 'inferOutcomeGs_ 2026-12-21 (10:00): the alert note');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] said he did not enquire, his son enquired for 2bhk'), 'Family Member Enquired', 'inferOutcomeGs_ 2026-12-21 (10:00): son enquired, not Not Enquired');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] wife made the enquiry, will share her number'), 'Family Member Enquired', 'inferOutcomeGs_ 2026-12-21 (10:00): wife made the enquiry');
    TestAssertEqual_(inferOutcomeGs_("[Call Connected] said he haven't enquired"), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-21 (10:00): plain not enquired unchanged');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] daughter picked up, asked to whatsapp details'), 'Family Member Answered', 'inferOutcomeGs_ 2026-12-21 (10:00): family member answered unchanged');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] need nearing handover project not ok with underconstruction'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): wants a near-possession home');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] call hang-up. Accordingly to profile he is not a client'), 'Not Interested', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): not a client per profile');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] He said no no and call hangy'), 'Not Interested', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): said no no');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Do call for project confirmation'), 'DNP', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): do call for');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Client said by mistake someone had shared his number'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): number shared by mistake');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] drop the plan of buying property.'), 'Not Interested', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): dropped the plan');
    TestAssertEqual_(inferOutcomeGs_('client declined interest with no next step'), 'Not Interested', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): AI: declined interest');
    TestAssertEqual_(inferOutcomeGs_('[Call Declined] customer declined the call'), 'Call Declined', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): a declined CALL stays Call Declined');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] client was ok with under construction, wants 2bhk'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-20 (19 Dec 17:00): ok with under construction still a requirement');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] Enquired about the project, not interested'), 'Not Interested', 'inferOutcomeGs_ 2026-12-19 10:00: enquiry then not interested stays Not Interested');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] DS'), 'Details Shared', 'inferOutcomeGs_ 2026-12-19: DS = details shared');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] DS on whatsapp, will call tomorrow'), 'Details Shared', 'inferOutcomeGs_ 2026-12-19: DS plus a callback reads like details shared plus a callback');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: Speaker 1: हेलो Speaker 2: wrong नंबर है।'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-19 Hindi script: wrong + Hindi-script number');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: नंबर गलत है'), 'Wrong Number', 'inferOutcomeGs_ 2026-12-19 Hindi script: number galat');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: मुझे इंटरेस्टेड नहीं है'), 'Not Interested', 'inferOutcomeGs_ 2026-12-19 Hindi script: interested nahi');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: अभी बिज़ी हूँ'), 'Busy', 'inferOutcomeGs_ 2026-12-19 Hindi script: busy in Hindi script');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: बाद में कॉल करो'), 'DNP', 'inferOutcomeGs_ 2026-12-19 Hindi script: call later in Hindi script');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: कॉल मत करो'), 'Do Not Disturb', 'inferOutcomeGs_ 2026-12-19 Hindi script: dont call in Hindi script');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: मैंने इंक्वायरी नहीं की'), 'Junk / Duplicate Lead', 'inferOutcomeGs_ 2026-12-19 Hindi script: did not enquire in Hindi script');
    TestAssertEqual_(inferOutcomeGs_('Call transcript: पहले ही बुक कर लिया'), 'Booked Elsewhere', 'inferOutcomeGs_ 2026-12-19 Hindi script: already booked in Hindi script');
    TestAssert_(inferOutcomeGs_('Call transcript: आप इंटरेस्टेड हो?') !== 'Not Interested', 'inferOutcomeGs_ 2026-12-19 Hindi script: a question about interest is not Not Interested');
    // 2026-12-19 (phase B1): CRM visit / follow-up and AI verdict lines. Now = 19 Dec 2026 12:00 IST.
    const B1_NOW = new Date('2026-12-19T06:30:00Z');
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Opportunity', last_visit_status: 'Visit Arranged', last_visit_date: '2026-12-17 11:00:00' }, B1_NOW, ''); TestAssert_(x.length === 1 && /Visit Arranged for 17 Dec is not marked done/.test(x[0]), 'leadSignalLinesGs_ phase B1: visit date passed ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_opp_intent: 'Yes', last_call_summary: '**Client Summary** - **Intent Level**: on hold *Reason*: x - **Deal Blocker**: None' }, B1_NOW, ''); TestAssert_(!x.some(function (s) { return /buying intent/.test(s); }), 'leadSignalLinesGs_ 2026-12-21: opp flag Yes but summary on hold -> no buying-intent line'); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_opp_intent: 'Yes', last_call_summary: '**Client Summary** - **Intent Level**: warm *Reason*: x' }, B1_NOW, ''); TestAssert_(x.some(function (s) { return /buying intent/.test(s); }), 'leadSignalLinesGs_ 2026-12-21: summary warm -> buying-intent line'); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_opp_intent: 'Yes' }, B1_NOW, ''); TestAssert_(x.some(function (s) { return /buying intent/.test(s); }), 'leadSignalLinesGs_ 2026-12-21: no summary -> buying-intent line kept'); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Opportunity', last_visit_status: 'Visit Arranged', last_visit_date: '2026-12-21' }, B1_NOW, ''); TestAssert_(x.length === 1 && /for 21 Dec - confirm it a day before/.test(x[0]), 'leadSignalLinesGs_ phase B1: visit in 2 days ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_visit_status: 'Revisit Arranged', last_visit_date: '2026-12-19' }, B1_NOW, ''); TestAssert_(x.length === 1 && /Revisit Arranged for today/.test(x[0]), 'leadSignalLinesGs_ phase B1: visit today ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_visit_status: 'Visit Arranged', last_visit_date: '2026-12-20' }, B1_NOW, 'Confirm the visit a day before and again 2 hours before.'); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: visit confirm line skipped when advice already says so ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_visit_status: 'Visit Arranged', last_visit_date: '2026-12-30' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: visit far ahead gets no line ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Opportunity', last_visit_status: 'Visit Done', last_visit_date: '2026-12-10' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: visit done gets no line ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_opp_intent: 'Yes' }, B1_NOW, ''); TestAssert_(x.length === 1 && /buying intent/.test(x[0]), 'leadSignalLinesGs_ phase B1: AI opp intent before Opportunity ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Opportunity', last_opp_intent: 'Yes' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: AI opp intent already Opportunity ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Not Updated', last_visit_intent: 'Yes' }, B1_NOW, ''); TestAssert_(x.length === 1 && /fix a site-visit date/.test(x[0]), 'leadSignalLinesGs_ phase B1: AI visit intent, no visit ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', last_visit_intent: 'No', last_opp_intent: 'No' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: AI visit intent No ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', next_followup_at: '2026-12-17 10:00:00', last_connect_time: '2026-12-16 18:00:00' }, B1_NOW, ''); TestAssert_(x.length === 1 && /follow-up date \(17 Dec\) has passed/.test(x[0]), 'leadSignalLinesGs_ phase B1: follow-up date passed, no call since ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', next_followup_at: '2026-12-17 10:00:00', last_connect_time: '2026-12-18 12:00:00' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: follow-up date passed but called since ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', next_followup_at: '2026-12-19 17:00:00' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: follow-up date today is not overdue ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', repeat_enquiries: 2 }, B1_NOW, ''); TestAssert_(x.length === 1 && /Enquired again \(2 repeat enquiries\)/.test(x[0]), 'leadSignalLinesGs_ phase B1: repeat enquiry ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Closed', last_opp_intent: 'Yes', repeat_enquiries: 3, next_followup_at: '2026-12-01' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: closed lead gets nothing ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect', closing_reason: 'Not interested', last_opp_intent: 'Yes' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: closing reason gets nothing ' + JSON.stringify(x)); })();
    (function () { const x = leadSignalLinesGs_({ current_stage: 'Suspect' }, B1_NOW, ''); TestAssert_(x.length === 0, 'leadSignalLinesGs_ phase B1: old import without the columns ' + JSON.stringify(x)); })();
    (function () {
      const ci = buildColIndex_(['lead_id', 'RM', 'current_stage', 'internal_status_comments', 'call_attempts', 'last_opp_intent', 'repeat_enquiries']);
      const row = ['9001', 'Test RM', 'Suspect', 'Test RM: [Call Connected] Interested, asked for the details - 2026-12-18 12:00', 1, 'Yes', 1];
      const t = overnightFollowupHintGs_(row, ci, B1_NOW, undefined);
      TestAssert_(/buying intent/.test(t) && /Enquired again \(1 repeat enquiry\)/.test(t) && t.indexOf('Share details on WhatsApp') === 0, 'overnightFollowupHintGs_ phase B1: the CRM / AI lines follow the history advice: ' + t);
    })();
    TestAssertEqual_(inferOutcomeGs_('asking about cidco lottery flat'), 'Government Housing Enquiry (Out of Scope)', 'inferOutcomeGs_ 2026-12-18: cidco lottery');
    TestAssertEqual_(inferOutcomeGs_('wants PMAY scheme flat'), 'Government Housing Enquiry (Out of Scope)', 'inferOutcomeGs_ 2026-12-18: pmay');
    TestAssert_(!!HISTORY_STOP_GS_['Government Housing Enquiry (Out of Scope)'] && !!HISTORY_STOP_ACTION_GS_['Government Housing Enquiry (Out of Scope)'] && !!HISTORY_STOP_PHRASE_GS_['Government Housing Enquiry (Out of Scope)'] && !!FOLLOWUP_SUGGESTIONS_GS_['Government Housing Enquiry (Out of Scope)'], 'Government housing outcome has suggestion, phrase and action');
    TestAssertContains_(HISTORY_STOP_ACTION_GS_['Government Housing Enquiry (Out of Scope)'], 'invest more', 'Government housing advice asks about investing more');
    TestAssert_(inferOutcomeGs_('client is a sr. manager') !== 'Government Housing Enquiry (Out of Scope)', 'inferOutcomeGs_ 2026-12-18: sr. is not SRA');
    TestAssertEqual_(inferOutcomeGs_('casual enquiry'), 'Brochure Only', 'inferOutcomeGs_ 2026-12-17 casual: casual enquiry');
    TestAssertEqual_(inferOutcomeGs_('client said it was a casual inquiry'), 'Brochure Only', 'inferOutcomeGs_ 2026-12-17 casual: client said it was a casual inquiry');
    TestAssertEqual_(inferOutcomeGs_('casually enquired'), 'Brochure Only', 'inferOutcomeGs_ 2026-12-17 casual: casually enquired');
    {
      // 2026-12-16 (17:00 alert): a [Call Connected] note that itself says they did not talk counts as not reached.
      const hung = historyEntriesGs_('Test RM One: [Call Connected] cx answer and hung up on the spot call again ringing - 2026-12-16 10:24', '');
      TestAssertEqual_(historyKindGs_(hung[0]), 'noreach', 'history kind: [Call Connected] + hung up -> noreach');
      const talk = historyEntriesGs_('Test RM One: [Call Connected] Client told he is in office asked to connect evening - 2026-12-16 14:22', '');
      TestAssertEqual_(historyKindGs_(talk[0]), 'conversation', 'history kind: [Call Connected] + asked to connect evening stays a conversation');
      const same = historyEntriesGs_('Test RM One: [Call Connected] Client said not interested - 2026-12-15 11:00 | Test RM One: Called her by Homesfy Dialer also, same reply - 2026-12-15 12:00', '');
      TestAssertEqual_(same[1].outcome, 'Not Interested', 'history: "same reply" repeats the previous note result');
      const sameFirst = historyEntriesGs_('Test RM One: same reply - 2026-12-15 12:00', '');
      TestAssert_(sameFirst[0].outcome !== 'Not Interested', 'history: "same reply" on the first note has nothing to repeat');
    }
    TestAssertEqual_(inferOutcomeGs_('no plan to buy right now'), 'Not Interested', 'inferOutcomeGs_ 2026-12-16: no plan to buy right now');
    TestAssertEqual_(inferOutcomeGs_('client said call on monday'), 'DNP', 'inferOutcomeGs_ 2026-12-16: client said call on monday');
    TestAssertEqual_(inferOutcomeGs_('looking plot in yerwada viman nagar side only not any option alredy suggested 2options'), 'No Matching Option', 'inferOutcomeGs_ 2026-12-14 no-match: looking plot in yerwada viman nagar side only not any option alredy suggested 2options');
    TestAssertEqual_(inferOutcomeGs_('no matching option in that area'), 'No Matching Option', 'inferOutcomeGs_ 2026-12-14 no-match: no matching option in that area');
    TestAssertEqual_(inferOutcomeGs_('already suggested 2 options to him'), 'No Matching Option', 'inferOutcomeGs_ 2026-12-14 no-match: already suggested 2 options to him');
    TestAssertEqual_(inferOutcomeGs_('looking plot in yerwada viman nagar side only'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-14 no-match: looking plot in yerwada viman nagar side only');
    TestAssertEqual_(inferOutcomeGs_('he has no option but to wait for possession, looking 2bhk'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-14 no-match: he has no option but to wait for possession, looking 2bhk');
    TestAssertContains_(HISTORY_CONV_ACTION_GS_['No Matching Option'], 'suggested option works', 'No Matching Option: the next step is to ask about the suggested options');
    TestAssertEqual_(inferOutcomeGs_('Cal back'), 'DNP', 'inferOutcomeGs_ 2026-12-13 keyword: Cal back');
    TestAssertEqual_(inferOutcomeGs_('Wednesday cal back'), 'DNP', 'inferOutcomeGs_ 2026-12-13 keyword: Wednesday cal back');
    TestAssertEqual_(inferOutcomeGs_('Next week cal back'), 'DNP', 'inferOutcomeGs_ 2026-12-13 keyword: Next week cal back');
    TestAssertEqual_(inferOutcomeGs_('Looking for ready to move in specifically'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-13 keyword: Looking for ready to move in specifically');
    TestAssertEqual_(inferOutcomeGs_('cx said looking in 6 mothn peossession ask for mauli deatils'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-13 keyword: cx said looking in 6 mothn peossession ask for mauli deatils');
    TestAssertEqual_(inferOutcomeGs_('cx already visit vir looking for rtmi'), 'Already Visited (Other Project)', 'inferOutcomeGs_ 2026-12-13 keyword: cx already visit vir looking for rtmi');
    TestAssertEqual_(inferOutcomeGs_('He said he\'s already having word with someone'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-13 keyword: He said he\'s already having word with someone');
    TestAssertEqual_(inferOutcomeGs_('CLOSE. CS is not able to come today.'), 'Not Interested', 'inferOutcomeGs_ 2026-12-13 keyword: CLOSE. CS is not able to come today.');
    TestAssertEqual_(inferOutcomeGs_('close to station, wants 2bhk'), 'Requirement Noted (No Status)', 'inferOutcomeGs_ 2026-12-13 keyword: close to station, wants 2bhk');
    TestAssertEqual_(inferOutcomeGs_('she is in touch other rm'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-14 keyword: '+'she is in touch other rm');
    TestAssertEqual_(inferOutcomeGs_('Said already had discussion with some from our team name not disclosed'), 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-14 keyword: '+'Said already had discussion with some from our team name not disclosed');
    TestAssertEqual_(inferOutcomeGs_('Not right time to discuss anything'), 'DNP', 'inferOutcomeGs_ 2026-12-14 keyword: '+'Not right time to discuss anything');
    TestAssertEqual_(inferOutcomeGs_('Client said present he is in office, he said he will only get back'), 'Busy', 'inferOutcomeGs_ 2026-12-14 keyword: '+'Client said present he is in office, he said he will only get back');
    TestAssertEqual_(inferOutcomeGs_('gave call again she is outside'), 'Busy', 'inferOutcomeGs_ 2026-12-14 keyword: '+'gave call again she is outside');
    TestAssertEqual_(inferOutcomeGs_('told health is not good comming on next weekend'), 'Visit Arranged', 'inferOutcomeGs_ 2026-12-14 keyword: '+'told health is not good comming on next weekend');
    TestAssertEqual_(inferOutcomeGs_('He asked for the details, he previously also enquired for another project with us in June.'), 'Interested', 'inferOutcomeGs_ 2026-12-14 keyword: '+'He asked for the details, he previously also enquired for another project with us in June.');
    TestAssert_(inferOutcomeGs_('had discussion with wife, will get back') !== 'Already With Another RM/CP', 'inferOutcomeGs_ 2026-12-14 not Already With Another RM/CP: '+'had discussion with wife, will get back');
    TestAssert_(inferOutcomeGs_('asked to visit our office tomorrow') !== 'Busy', 'inferOutcomeGs_ 2026-12-14 not Busy: '+'asked to visit our office tomorrow');
    TestAssert_(inferOutcomeGs_('he is outside india, nri') !== 'Busy', 'inferOutcomeGs_ 2026-12-14 not Busy: '+'he is outside india, nri');
    TestAssertEqual_(inferOutcomeGs_('Do not call this number again'), 'Do Not Disturb', 'inferOutcomeGs_: DND takes priority over other signals in the same comment');
    TestAssertEqual_(inferOutcomeGs_('---'), 'No Real Update', 'inferOutcomeGs_: punctuation-only comment resolves to No Real Update');
    TestAssertEqual_(inferOutcomeGs_('Client seemed happy with the pricing overall'), 'Update', 'inferOutcomeGs_: real text matching no known signal falls through to generic "Update"');
    TestAssertEqual_(inferOutcomeGs_('site visit scheduled for tomorrow'), 'Visit Arranged', 'inferOutcomeGs_: "site visit" + future framing resolves to Visit Arranged');
    TestAssertEqual_(inferOutcomeGs_('looking for a place on rent'), 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_: explicit rental request resolves out-of-scope');
    TestAssertEqual_(inferOutcomeGs_('currently on rent, wants to buy'), 'Update', 'inferOutcomeGs_: "currently on rent" (their present situation, not what they want) does NOT trip the rental exclusion');

    // ---- New rules added 2026-08-28 from a real Unmatched_Comments_Log
    // batch review — see OUTCOME_RULES_GS_'s own top-of-array comment. ----
    TestAssertEqual_(inferOutcomeGs_('SHE SAID CALL ME 3.30 PM'), 'DNP', 'inferOutcomeGs_: "call me <time>" (the "me" breaks the plain "call"+time phrase match) resolves via DNP\'s own test()');
    TestAssertEqual_(inferOutcomeGs_('asked me to connect tomorrow at 11 Am'), 'DNP', 'inferOutcomeGs_: "asked me to connect <time>" resolves to DNP');
    TestAssertEqual_(inferOutcomeGs_('Client told to connect on evening'), 'DNP', 'inferOutcomeGs_: "told to connect <time>" resolves to DNP');
    TestAssertEqual_(inferOutcomeGs_('Said mujhe 4 baje call karo'), 'DNP', 'inferOutcomeGs_: Hindi/Hinglish "call karo" resolves to DNP');
    TestAssertEqual_(inferOutcomeGs_('Fake enquiry'), 'Junk / Duplicate Lead', 'inferOutcomeGs_: "fake enquiry" resolves to the new Junk / Duplicate Lead outcome');
    TestAssertEqual_(inferOutcomeGs_('Duplicate lead of embassy'), 'Junk / Duplicate Lead', 'inferOutcomeGs_: "duplicate lead" resolves to Junk / Duplicate Lead');
    TestAssertEqual_(inferOutcomeGs_('Already booked in kohinoor Riverdale'), 'Booked Elsewhere', 'inferOutcomeGs_: "already booked <project>" (no "elsewhere" qualifier) still resolves to Booked Elsewhere');
    TestAssertEqual_(inferOutcomeGs_('need a cross for siddha sky today'), 'Needs Cross-Team Routing', 'inferOutcomeGs_: "need a cross" resolves to the new Needs Cross-Team Routing outcome');
    TestAssertEqual_(inferOutcomeGs_('Does not exist number'), 'Wrong Number', 'inferOutcomeGs_: "does not exist" resolves to Wrong Number');
    TestAssertEqual_(inferOutcomeGs_('no incoming calls'), 'Switched Off', 'inferOutcomeGs_: "no incoming calls" resolves to Switched Off');
    TestAssertEqual_(inferOutcomeGs_('call rejected'), 'Call Declined', 'inferOutcomeGs_: "call rejected" resolves to Call Declined');
    TestAssertEqual_(inferOutcomeGs_('tried multiple times but no respond to call and txt'), 'RNR', 'inferOutcomeGs_: "no respond" (vs "no response") still resolves to RNR');
    TestAssertEqual_(inferOutcomeGs_('Not attending calls, even web calls'), 'RNR', 'inferOutcomeGs_: "not attending" resolves to RNR');
    TestAssertEqual_(inferOutcomeGs_('Will update next week for visit'), 'Considering', 'inferOutcomeGs_: "will update" resolves to Considering');
    TestAssertEqual_(inferOutcomeGs_('Looking 2 bhk under 50 lac'), 'Requirement Noted (No Status)', 'inferOutcomeGs_: bare "Looking <BHK>" (no "for") resolves to the new Requirement Noted outcome');
    TestAssertEqual_(inferOutcomeGs_('He want 2bhk in sheth montana'), 'Requirement Noted (No Status)', 'inferOutcomeGs_: "want" + a BHK mention resolves to Requirement Noted');
    TestAssertEqual_(inferOutcomeGs_('1bhk in 50L'), 'Update', 'inferOutcomeGs_: a bare requirement fragment with no seeking VERB at all stays "Update" — Requirement Noted needs a seeking word, not just a property mention');
    TestAssertEqual_(inferOutcomeGs_('client is not reveling the proper requirement'), 'Update', 'inferOutcomeGs_: the word "requirement" alone (no seeking verb) does not trip Requirement Noted');
    TestAssertEqual_(inferOutcomeGs_('Not giving BPCL'), 'BPCL Not Shared', 'inferOutcomeGs_: "not giving BPCL" resolves to the new BPCL Not Shared outcome (BPCL confirmed by the user as Budget/Possession timeline/Configuration/Location)');
    TestAssertEqual_(inferOutcomeGs_('bpcl not given'), 'BPCL Not Shared', 'inferOutcomeGs_: "bpcl not given" resolves to BPCL Not Shared');
    TestAssertEqual_(inferOutcomeGs_('he not cleared BPCL'), 'BPCL Not Shared', 'inferOutcomeGs_: "not cleared BPCL" resolves to BPCL Not Shared');
    TestAssertEqual_(inferOutcomeGs_('customer confirmed BPCL yesterday'), 'Update', 'inferOutcomeGs_: "BPCL" WITHOUT a nearby negation word does not trip BPCL Not Shared');
    TestAssertEqual_(inferOutcomeGs_('Already visited Springshire on 15th august and other options.'), 'Already Visited (Other Project)', 'inferOutcomeGs_: "already visited <project>" resolves to the new Already Visited outcome (deliberately without diagnosing ours vs a competitor\'s)');
    TestAssertEqual_(inferOutcomeGs_('He has already visited Aranya, monte south, lodha park.'), 'Already Visited (Other Project)', 'inferOutcomeGs_: "has already visited" resolves to Already Visited (Other Project)');
    TestAssertContains_(FOLLOWUP_SUGGESTIONS_GS_['Already Visited (Other Project)'], 'DIFFERENT project options', 'FOLLOWUP_SUGGESTIONS_GS_: "Already Visited" suggests sharing different options rather than diagnosing which case it is');

    // ---- FE-1..3 (2026-10-13): short signal words that fuzzy-matched unrelated words. The same phrases are asserted against
    // the JS twin in tests/frontend-harness.html. ----
    TestAssert_(inferOutcomeGs_('Client still deciding') !== 'Call Declined', 'inferOutcomeGs_ (FE-1): "still deciding" is NOT Call Declined (got ' + inferOutcomeGs_('Client still deciding') + ')');
    TestAssertEqual_(inferOutcomeGs_('declining'), 'Call Declined', 'inferOutcomeGs_ (FE-1): exact "declining" is still Call Declined');
    TestAssertEqual_(inferOutcomeGs_('declined'), 'Call Declined', 'inferOutcomeGs_ (FE-1): "declined" is still Call Declined');
    TestAssertEqual_(inferOutcomeGs_('call declined'), 'Call Declined', 'inferOutcomeGs_ (FE-1): "call declined" is still Call Declined');
    TestAssert_(inferOutcomeGs_('Voice broken') !== 'Channel Partner / Broker Lead', 'inferOutcomeGs_ (FE-2): "voice broken" is NOT CP/Broker (got ' + inferOutcomeGs_('Voice broken') + ')');
    TestAssertEqual_(inferOutcomeGs_('He is a broker'), 'Channel Partner / Broker Lead', 'inferOutcomeGs_ (FE-2): "broker" is still CP/Broker');
    TestAssertEqual_(inferOutcomeGs_('works with brokers'), 'Channel Partner / Broker Lead', 'inferOutcomeGs_ (FE-2): plural "brokers" is still CP/Broker (literal entry)');
    TestAssert_(inferOutcomeGs_('bringing wife next week') !== 'Ringing / RNR', 'inferOutcomeGs_ (FE-3): "bringing wife" is NOT Ringing (got ' + inferOutcomeGs_('bringing wife next week') + ')');
    TestAssertEqual_(inferOutcomeGs_('ringing no answer later'), 'RNR', 'inferOutcomeGs_ (FE-3): RNR rule still wins over Ringing when both are present');
    TestAssertEqual_(inferOutcomeGs_('rining'), 'Ringing / RNR', 'inferOutcomeGs_ (FE-3): the common typo "rining" still resolves (literal entry)');
    TestAssertEqual_(inferOutcomeGs_('RNR'), 'RNR', 'inferOutcomeGs_ (FE-3): "RNR" still resolves');
    TestAssert_(inferOutcomeGs_('asked to let him know the price') !== 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_ (FE-3): "asked to let him know" is NOT Resale/Rental (got ' + inferOutcomeGs_('asked to let him know the price') + ')');
    TestAssert_(inferOutcomeGs_('will try to let you know') !== 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_ (FE-3): "to let you know" is NOT Resale/Rental');
    TestAssertEqual_(inferOutcomeGs_('flat is to let'), 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_ (FE-3): "flat is to let" is still Resale/Rental');
    TestAssertEqual_(inferOutcomeGs_('wants a to-let flat'), 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_ (FE-3): "to-let flat" is still Resale/Rental');
    TestAssertEqual_(inferOutcomeGs_('resale only'), 'Resale / Rental (Out of Scope)', 'inferOutcomeGs_ (FE-3): "resale" is unchanged');

    // ---- SE-3 (2026-10-13): dated entries need the "Name:" prefix, like the dashboard's parseActionLog ----
    TestAssertEqual_(parseDatedCommentEntries_('Test RM One: Ringing - 2026-08-17 10:00 | Ringing - 2026-08-17 11:00', '').length, 1, 'parseDatedCommentEntries_ (SE-3): an entry without a "Name:" prefix is not counted');
    TestAssertEqual_(latestCommentTimestamp_('Test RM One: Busy - 2026-08-17 09:00 | no name - 2026-08-17 12:00', '').getTime(), new Date('2026-08-17T09:00:00+05:30').getTime(), 'latestCommentTimestamp_ (SE-3): an unprefixed later entry does not count as the latest comment');

    // ---- FOLLOWUP_SUGGESTIONS_GS_ completeness ----
    // Every outcome inferOutcomeGs_ can possibly return must have a
    // suggestion — a missing one would silently print "undefined" in a
    // real email.
    // "Update" is deliberately EXCLUDED here — it's inferOutcomeGs_'s own
    // generic fallback for "matched no rule at all", and
    // overnightFollowupHintGs_'s `||` already routes it to
    // unmatchedFollowUpGs_ instead (checked directly below) — every named
    // rule outcome plus "No Real Update" is the real complete set that
    // needs its own suggestion text.
    const allPossibleOutcomes = OUTCOME_RULES_GS_.map(function (r) { return r.outcome; }).concat(['No Real Update'])
      .filter(function (o, i, all) { return all.indexOf(o) === i; }); // several rules can share one outcome - check each once
    allPossibleOutcomes.forEach(function (outcome) {
      TestAssert_(!!FOLLOWUP_SUGGESTIONS_GS_[outcome], 'FOLLOWUP_SUGGESTIONS_GS_: has a real entry for outcome "' + outcome + '"');
    });
    TestAssertEqual_(FOLLOWUP_SUGGESTIONS_GS_['Update'], undefined, 'FOLLOWUP_SUGGESTIONS_GS_: "Update" has NO entry by design — confirms the fallback below is really being exercised');
    TestAssertContains_(FOLLOWUP_SUGGESTIONS_GS_['Interested'], 'next step', 'FOLLOWUP_SUGGESTIONS_GS_: spot-check "Interested" text content');

    // ---- unmatchedFollowUpGs_ ----
    TestAssertContains_(unmatchedFollowUpGs_('', ''), 'Manual review required', 'unmatchedFollowUpGs_: blank comment gets the generic manual-review line');
    TestAssertContains_(unmatchedFollowUpGs_('client mentioned a birthday party', 'Test RM One'), 'Test RM One', 'unmatchedFollowUpGs_: quotes back the logger name when given');
    TestAssertContains_(unmatchedFollowUpGs_('client mentioned a birthday party', 'Test RM One'), 'birthday party', 'unmatchedFollowUpGs_: quotes back the actual comment text');

    // ---- FOLLOWUP_MODIFIERS_GS_ / detectFollowupModifiersGs_ ----
    let clauses = detectFollowupModifiersGs_('Not interested, budget is too high for them', 'Not Interested');
    TestAssert_(clauses.length === 1, 'detectFollowupModifiersGs_: budgetConcern fires alongside a different primary outcome');
    TestAssertContains_(clauses[0], 'budget concern', 'detectFollowupModifiersGs_: budgetConcern clause text is the expected one');

    clauses = detectFollowupModifiersGs_('Too expensive for us right now', 'Budget Concern');
    TestAssertEqual_(clauses.length, 0, 'detectFollowupModifiersGs_: budgetConcern is suppressed (skipIf) when the PRIMARY outcome is already Budget Concern');

    clauses = detectFollowupModifiersGs_('Call after 7pm please', 'DNP');
    TestAssertContains_(clauses.join(' '), 'after 7pm', 'detectFollowupModifiersGs_: preferredTime quotes back the exact time phrase found');

    // FE-4 (2026-10-13): an hour needs am/pm or minutes; a number of days/weeks or a budget is not a time.
    TestAssert_(detectFollowupModifiersGs_('call after 2 days', 'DNP').join(' ').indexOf('specific time') === -1, 'detectFollowupModifiersGs_ (FE-4): "after 2 days" is NOT read as a specific time');
    TestAssert_(detectFollowupModifiersGs_('budget around 1.25 cr', 'Update').join(' ').indexOf('specific time') === -1, 'detectFollowupModifiersGs_ (FE-4): "around 1.25 cr" is NOT read as a specific time');
    TestAssertContains_(detectFollowupModifiersGs_('call around 5:30', 'DNP').join(' '), '"around 5:30"', 'detectFollowupModifiersGs_ (FE-4): minutes alone still count ("around 5:30")');
    TestAssertContains_(detectFollowupModifiersGs_('call before 10 a.m. tomorrow', 'DNP').join(' '), '"before 10 a.m."', 'detectFollowupModifiersGs_ (FE-4): "before 10 a.m." still counts');
    TestAssertContains_(detectFollowupModifiersGs_('call by 5.30pm', 'DNP').join(' '), '"by 5.30pm"', 'detectFollowupModifiersGs_ (FE-4): "by 5.30pm" still counts');

    clauses = detectFollowupModifiersGs_('Prefer evening calls only', 'DNP');
    TestAssertContains_(clauses.join(' '), 'evening', 'detectFollowupModifiersGs_: preferredTime falls back to a part-of-day match with no exact hour');

    clauses = detectFollowupModifiersGs_('Only reach me on whatsapp, dont call', 'DNP');
    TestAssertContains_(clauses.join(' '), 'WhatsApp', 'detectFollowupModifiersGs_: preferredChannel fires for an explicit WhatsApp-only preference');

    clauses = detectFollowupModifiersGs_('whatsapp message sent, no reply yet', 'WhatsApp Sent');
    TestAssertEqual_(clauses.length, 0, 'detectFollowupModifiersGs_: preferredChannel does NOT fire on a bare "whatsapp" mention with no explicit preference word');

    clauses = detectFollowupModifiersGs_('need to discuss with husband before deciding', 'Considering');
    TestAssertContains_(clauses.join(' '), "wasn't part of this call", 'detectFollowupModifiersGs_: decisionMakerElsewhere fires when both a family word and a consult word are present');

    clauses = detectFollowupModifiersGs_('husband called earlier today', 'Update');
    TestAssertEqual_(clauses.length, 0, 'detectFollowupModifiersGs_: decisionMakerElsewhere does NOT fire on a bare family-word mention with no consult word');

    // Multiple modifiers can stack on ONE comment.
    clauses = detectFollowupModifiersGs_('Budget too high, call after 6pm, need to discuss with wife', 'Update');
    TestAssertEqual_(clauses.length, 3, 'detectFollowupModifiersGs_: all 3 applicable modifiers fire together on one comment (budget + time + decision-maker)');

    TestAssertEqual_(detectFollowupModifiersGs_('', 'Update').length, 0, 'detectFollowupModifiersGs_: blank comment produces no clauses');

    // ---- overnightStatusLabelGs_ ----
    TestAssertEqual_(overnightStatusLabelGs_('opportunity'), 'Opportunity', 'overnightStatusLabelGs_: canonical stage is Title Cased');
    TestAssertEqual_(overnightStatusLabelGs_('gross eoi application'), 'Gross Eoi Application', 'overnightStatusLabelGs_: multi-word canonical stage is Title Cased');
    TestAssertEqual_(overnightStatusLabelGs_('Some Weird Custom Stage'), 'Some Weird Custom Stage', 'overnightStatusLabelGs_: unrecognized stage passes through verbatim rather than disappearing');
    TestAssertEqual_(overnightStatusLabelGs_(''), 'Unrecognized Stage', 'overnightStatusLabelGs_: blank stage gets an explicit placeholder, not an empty string');

    // ---- latestOutcomeGs_: owner filter, unattributed default-include ----
    const header = TestFixture_leadsHeader_();
    function buildRow(overrides) {
      const defaults = { lead_id: 'L-1', client_id: 'C-1', RM: 'Test RM One' };
      const merged = Object.assign({}, defaults, overrides || {});
      return { row: header.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; }), colIndex: buildColIndex_(header) };
    }

    // Entry logged by a DIFFERENT named RM is excluded.
    let f = buildRow({ internal_status_comments: 'Some Other RM: Not interested - 2026-08-15 10:00' });
    TestAssertEqual_(latestOutcomeGs_(f.row, f.colIndex), null, 'latestOutcomeGs_: an entry logged by a different named RM is excluded entirely, leaving nothing');

    // Entry logged by the row's own RM is included.
    f = buildRow({ internal_status_comments: 'Test RM One: Not interested - 2026-08-15 10:00' });
    let outcome = latestOutcomeGs_(f.row, f.colIndex);
    TestAssert_(!!outcome && outcome.outcome === 'Not Interested', 'latestOutcomeGs_: an entry logged by the row\'s own RM is included and classified');

    // Unattributed entry (no "Name:" prefix at all) defaults to included,
    // per the documented heuristic — not compulsory-excluded just for
    // lacking a name. Checked via comment/loggedBy, not a specific
    // inferred outcome label — outcome CLASSIFICATION is already covered
    // by the inferOutcomeGs_ tests above; this test is only about the
    // owner-filter's inclusion behavior.
    f = buildRow({ internal_status_comments: 'No real update from client this time' });
    outcome = latestOutcomeGs_(f.row, f.colIndex);
    TestAssert_(!!outcome && outcome.comment === 'No real update from client this time', 'latestOutcomeGs_: an unattributed (no "Name:" prefix) entry defaults to included');
    TestAssertEqual_(outcome.loggedBy, '', 'latestOutcomeGs_: correctly reports no logger name for an unattributed entry');

    // Blank owner-logged entry is skipped in favor of an earlier one WITH
    // text, even though the blank one has a newer timestamp.
    f = buildRow({ internal_status_comments: 'Test RM One: Not enquired - 2026-08-15 16:44 | Test RM One: - 2026-08-16 09:03' });
    outcome = latestOutcomeGs_(f.row, f.colIndex);
    TestAssertEqual_(outcome.comment, 'Not enquired', 'latestOutcomeGs_: a later BLANK entry is skipped in favor of an earlier entry that actually says something');

    // Falls back to last_comment only when there are no structured entries at all.
    f = buildRow({ internal_status_comments: '', stage_comments: '', last_comment: 'Client asked about pricing' });
    outcome = latestOutcomeGs_(f.row, f.colIndex);
    TestAssert_(!!outcome && outcome.comment === 'Client asked about pricing', 'latestOutcomeGs_: falls back to last_comment when there is no structured comment-log entry at all');

    // No comments anywhere at all -> null (caller falls back to noCommentFollowUpGs_).
    f = buildRow({ internal_status_comments: '', stage_comments: '', last_comment: '' });
    TestAssertEqual_(latestOutcomeGs_(f.row, f.colIndex), null, 'latestOutcomeGs_: returns null when there is truly no comment anywhere');

    // ---- overnightFollowupHintGs_ / latestOutcomeGs_: generic "Update"
    // outcome (matches no rule at all) falls through to unmatchedFollowUpGs_'s
    // quoted-comment text, since FOLLOWUP_SUGGESTIONS_GS_ has no entry for
    // "Update" by design (confirmed above).
    f = buildRow({ internal_status_comments: 'Test RM One: Client seemed happy with the pricing overall - 2026-08-15 10:00' });
    TestAssertEqual_(latestOutcomeGs_(f.row, f.colIndex).outcome, 'Update', 'sanity: this comment really does classify as the generic "Update" outcome');
    // 2026-11-23: comments are read, never quoted back - an unclassified note gets a plain "confirm and log" step instead.
    const hUpdate = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssert_(hUpdate.indexOf('Client seemed happy with the pricing overall') === -1, 'no-quote: an "Update" comment is not quoted back (got: ' + hUpdate + ')');
    TestAssertContains_(hUpdate, 'The note does not say what was agreed', 'no-quote: an "Update" comment gets a confirm-and-log step, not an undefined suggestion');

    // ---- noCommentFollowUpGs_: 3 tiers ----
    f = buildRow({ call_attempts: 3 });
    TestAssertContains_(noCommentFollowUpGs_(f.row, f.colIndex, now, null), 'Call now and log what happened', 'noCommentFollowUpGs_: no baseline at all -> generic "connect and log the outcome"');

    const staleBaseline = { atMs: TestFixture_hoursAgo_(now, 6).getTime(), call_attempts: 3 };
    f = buildRow({ call_attempts: 3 }); // unchanged since the baseline
    TestAssertContains_(noCommentFollowUpGs_(f.row, f.colIndex, now, staleBaseline), 'No new calls in over 4 hours', 'noCommentFollowUpGs_: baseline is 6h+ old AND attempts unchanged -> "no new attempts, connect ASAP"');

    f = buildRow({ call_attempts: 6 }); // 3 more attempts since the baseline
    const followupText = noCommentFollowUpGs_(f.row, f.colIndex, now, staleBaseline);
    TestAssertContains_(followupText, '3 more call attempt', 'noCommentFollowUpGs_: baseline is stale AND attempts increased -> reports the real delta');

    // 2026-12-13 (owner; leads 2294797 / 2294744): calls made but not logged are named after the 4-hour baseline too.
    const base1 = { atMs: TestFixture_hoursAgo_(now, 6).getTime(), call_attempts: 1 };
    f = buildRow({ call_attempts: 1, call_count: 1, duration: 45 });
    TestAssertEqual_(noCommentFollowUpGs_(f.row, f.colIndex, now, base1),
      'Log what the customer said, then call back. 1 call dialled and connected, but nothing logged in the CRM. No new calls in over 4 hours.',
      'no-comment, stale baseline: a connected call with nothing logged says so (lead 2294797)');
    f = buildRow({ call_attempts: 1, call_count: 0, duration: 0 });
    TestAssertEqual_(noCommentFollowUpGs_(f.row, f.colIndex, now, base1),
      'Call again and log what happened. 1 call dialled but nothing logged in the CRM. No new calls in over 4 hours.',
      'no-comment, stale baseline: a dial with nothing logged says so (lead 2294744)');
    f = buildRow({ call_attempts: 1, call_count: 1, duration: 3 });
    TestAssertContains_(noCommentFollowUpGs_(f.row, f.colIndex, now, base1), 'Call again and log what happened. 1 call dialled but nothing',
      'no-comment: a 3-second connect (pickup-and-drop / IVR) is not called a connected call');
    f = buildRow({ call_attempts: 0 });
    TestAssertEqual_(noCommentFollowUpGs_(f.row, f.colIndex, now, { atMs: base1.atMs, call_attempts: 0 }), 'Call now. No new calls in over 4 hours. No comment added yet.',
      'no-comment, stale baseline, never dialled: wording unchanged');
    f = buildRow({ call_attempts: 4, call_count: 2, duration: 120 });
    TestAssertEqual_(noCommentFollowUpGs_(f.row, f.colIndex, now, base1),
      'Log what the customer said, keep calling + send WhatsApp. 3 more call attempts since the last check. 4 calls dialled, 2 connected, but nothing logged in the CRM.',
      'no-comment, more attempts since the baseline: total dialled / connected named');
    f = buildRow({ call_attempts: 2, call_count: 2, duration: 60 });
    TestAssertEqual_(noCommentFollowUpGs_(f.row, f.colIndex, now, null),
      'Log what the customer said, then call back. 2 calls dialled, all connected, but nothing logged in the CRM yet.',
      'no-comment, no baseline: connected calls lead with "log what the customer said"');

    const freshBaseline = { atMs: TestFixture_hoursAgo_(now, 1).getTime(), call_attempts: 3 };
    f = buildRow({ call_attempts: 3 });
    TestAssertContains_(noCommentFollowUpGs_(f.row, f.colIndex, now, freshBaseline), 'Call now and log what happened', 'noCommentFollowUpGs_: baseline is under 4h old -> generic line regardless of attempts (too soon to compare)');

    // ---- overnightFollowupHintGs_ end-to-end (primary + modifier stacking) ----
    f = buildRow({ internal_status_comments: 'Test RM One: Budget too high, call after 6pm - 2026-08-15 10:00' });
    const hint = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(hint, 'Confirm their real budget, then offer a better-fit option or payment plan.', 'overnightFollowupHintGs_: primary Budget Concern suggestion text is present');
    TestAssertContains_(hint, 'after 6pm', 'overnightFollowupHintGs_: preferredTime modifier clause is appended after the primary suggestion');

    f = buildRow({ internal_status_comments: '', stage_comments: '', last_comment: '' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Call now and log what happened', 'overnightFollowupHintGs_: falls through to noCommentFollowUpGs_ when there is no comment at all');

    // ---- P-5 (2026-11-05): only the returned comment is classified, and each text once per execution ----
    {
      const realUncached = inferOutcomeUncachedGs_;
      let calls = 0;
      inferOutcomeUncachedGs_ = function (c) { calls++; return realUncached(c); };
      INFER_OUTCOME_CACHE_GS_.clear();
      try {
        const r = buildRow({ RM: 'Test RM One', stage_comments: '', last_comment: '', internal_status_comments:
          'Test RM One: P5 first note - 2026-11-01 10:00 | Test RM One: P5 second note - 2026-11-02 10:00 | Test RM One: P5 busy call later - 2026-11-03 10:00' });
        const latest = latestOutcomeGs_(r.row, r.colIndex);
        TestAssertEqual_(latest.comment + ' -> ' + calls, 'P5 busy call later -> 1', 'P-5: of three history entries only the returned (newest) one is classified');
        TestAssertEqual_(latest.outcome, realUncached('P5 busy call later'), 'P-5: …with the same outcome as before');
        latestOutcomeGs_(r.row, r.colIndex);
        TestAssertEqual_(calls, 1, 'P-5: the same comment text is classified once per execution (cache)');
      } finally { inferOutcomeUncachedGs_ = realUncached; INFER_OUTCOME_CACHE_GS_.clear(); }
    }

    // ---- P8 (2026-12-11): detectFollowupModifiersGs_ is cached per (comment, primary outcome), like inferOutcomeGs_ ----
    {
      const realModUncached = detectFollowupModifiersUncachedGs_;
      let modCalls = 0;
      detectFollowupModifiersUncachedGs_ = function (c, p) { modCalls++; return realModUncached(c, p); };
      FOLLOWUP_MODIFIERS_CACHE_GS_.clear();
      try {
        const text = 'P8 client said budget is tight, call back next week';
        const a1 = detectFollowupModifiersGs_(text, 'Update');
        TestAssertEqual_(JSON.stringify(a1), JSON.stringify(realModUncached(text, 'Update')), 'P8: the cached answer is the uncached answer');
        a1.push('changed by a caller');
        const a2 = detectFollowupModifiersGs_(text, 'Update');
        TestAssertEqual_(modCalls + '|' + JSON.stringify(a2), '1|' + JSON.stringify(realModUncached(text, 'Update')), 'P8: the same comment is worked out once, and a caller changing its copy does not change the cache');
        detectFollowupModifiersGs_(text, 'Budget Concern');
        TestAssertEqual_(modCalls, 2, 'P8: a different primary outcome is a different entry (it can suppress a clause)');
      } finally { detectFollowupModifiersUncachedGs_ = realModUncached; FOLLOWUP_MODIFIERS_CACHE_GS_.clear(); }
    }

    // ---- 2026-11-20: full-history follow-up (historyFollowUpGs_) - every comment is read, not just the newest ----
    // Rule 2: talked before, now only unanswered tries -> recap the conversation + the streak + best milestone.
    f = buildRow({ internal_status_comments:
      'Test RM One: Site visit done, liked 2bhk, budget 1.2 cr - 2026-11-10 12:00 | Test RM One: discussing with wife, call back - 2026-11-12 11:00 | ' +
      'Test RM One: rnr - 2026-11-14 10:00 | Test RM One: switched off - 2026-11-15 10:00 | Test RM One: rnr - 2026-11-16 18:00' });
    let h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Last spoke 12 Nov (asked for a callback; wants 2 BHK, budget ₹1.2 Cr).', 'history rule 2: names the date and what the last conversation was about, without quoting it');
    TestAssertContains_(h, '3 calls unanswered since; last: no answer (16 Nov).', 'history rule 2: counts the unanswered streak since that conversation');
    TestAssertContains_(h, 'site visit done', 'history rule 2: reminds of the best milestone reached earlier');
    // 2026-11-25 (user request: readable for the sales team): the action comes first, with the WhatsApp step; no "History:" line.
    TestAssert_(/^Call again /.test(h) && h.indexOf(' + WhatsApp a reminder. ') !== -1 && h.indexOf('History:') === -1, 'readable: action first, WhatsApp step, no History line (got: ' + h + ')');

    // Rule 1: a STOP with nothing real after it wins, even if no-reach tries follow.
    f = buildRow({ internal_status_comments: 'Test RM One: interested in 3bhk - 2026-11-10 12:00 | Test RM One: not interested anymore - 2026-11-12 11:00 | Test RM One: rnr - 2026-11-13 10:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Confirm it is final, then close it as Not Interested.', 'history rule 1: STOP advice is used');
    TestAssertContains_(h, 'Logged 12 Nov: not interested / not looking', 'history rule 1: says what was said and when, in plain words');
    TestAssert_(h.indexOf('not interested anymore') === -1, 'history rule 1: the comment itself is not quoted');

    // A later conversation overrides an old STOP (rule 4 + note).
    f = buildRow({ internal_status_comments: 'Test RM One: not interested - 2026-11-10 12:00 | Test RM One: site visit scheduled sunday - 2026-11-12 11:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Confirm the visit a day before and again 2 hours before; send the location pin on WhatsApp.', 'history rule 4: a later conversation overrides an old STOP');
    TestAssertContains_(h, 'but the talk continued', 'history rule 4: the old STOP is still mentioned as a note');

    // Rule 3: never reached, 6 tries over 3 days -> switch slot + WhatsApp + close as Not Contactable.
    f = buildRow({ internal_status_comments: ['2026-11-10 10:00', '2026-11-10 17:00', '2026-11-11 10:00', '2026-11-11 17:00', '2026-11-12 10:00', '2026-11-12 17:00']
      .map(function (t) { return 'Test RM One: rnr - ' + t; }).join(' | ') });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, '6 calls since 10 Nov, none answered; last: no answer (12 Nov). Never spoken to.', 'history rule 3: counts tries and days');
    TestAssertContains_(h, 'Not Contactable', 'history rule 3: advises closing as Not Contactable after 2 more days');
    TestAssertContains_(h, 'Never spoken to.', 'history rule 3: History line says there was never a conversation');

    // Rule 4: requirement from an EARLIER comment is carried; preference clause from an earlier comment too.
    f = buildRow({ internal_status_comments: 'Test RM One: looking for 2bhk under 90 lakh, call after 6pm - 2026-11-10 12:00 | Test RM One: client interested, wants pricing - 2026-11-12 11:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Share details on WhatsApp and fix a site-visit date in the same call.', 'history rule 4: advice for the latest conversation');
    TestAssertContains_(h, 'Wants 2 BHK, budget ₹90 L.', 'history rule 4: requirement facts from an earlier comment are carried, not the comment');
    // 2026-12-14: the callback action uses the day/time the note names, and the new how-to-follow-up wording.
    TestAssertEqual_(historyCallbackWhenGs_('call me tomorrow at 4 pm'), 'tomorrow at 4 pm', 'historyCallbackWhenGs_: call me tomorrow at 4 pm');
    TestAssertEqual_(historyCallbackWhenGs_('asked to call after 6'), 'after 6', 'historyCallbackWhenGs_: asked to call after 6');
    TestAssertEqual_(historyCallbackWhenGs_('call back on monday evening'), 'monday evening', 'historyCallbackWhenGs_: call back on monday evening');
    TestAssertEqual_(historyCallbackWhenGs_('cb 5:30pm'), 'at 5:30 pm', 'historyCallbackWhenGs_: cb 5:30pm');
    TestAssertEqual_(historyCallbackWhenGs_('call back tomorrow'), 'tomorrow', 'historyCallbackWhenGs_: call back tomorrow');
    TestAssertEqual_(historyCallbackWhenGs_('call back after 2 days'), '', 'historyCallbackWhenGs_: call back after 2 days');
    // 2026-12-15 (user: "read all transcripts in all emails"): a call transcript is read like a comment; the alert never quotes it.
    {
      const tci = { lead_id: 0, RM: 1, internal_status_comments: 2, stage_comments: 3, call_transcripts: 4 };
      const pad = ' the customer spoke about the project location and the amenities, asked about the payment plan and the floor options, and said the family will also join the next discussion about the flat. the customer spoke about the project location and the amenities, asked about the payment plan and the floor options, and said the family will also join the next discussion about the flat.';
      const txRow = ['L-TX', 'Test RM One', '', '', '2026-11-12 11:00 Phone Test RM One [quality 3.0/5]: hello sir,' + pad + ' please call me tomorrow at 4 pm'];
      TestAssertContains_(overnightFollowupHintGs_(txRow, tci, now, null), 'Call back tomorrow at 4 pm, the time agreed with the client.', 'transcripts: a call transcript with no comment gives the specific advice');
      const txRow2 = ['L-TX2', 'Test RM One', '', '', '2026-11-12 11:00 Phone Test RM One [quality 3.0/5]: hello sir xyz qwerty lorem ipsum dolor sit amet ' + 'abc def ghi jkl mno pqr stu vwx yz '.repeat(12)];
      overnightFollowupHintGs_(txRow2, tci, now, null);
      TestAssertEqual_(FOLLOWUP_LAST_GENERIC_GS_, 'NO KEYWORD MATCH in the latest call transcript (text not shown - customer details)', 'transcripts: an unreadable transcript is flagged without quoting it');
      const noTx = ['L-TX3', 'Test RM One', '', '', ''];
      overnightFollowupHintGs_(noTx, tci, now, null);
      TestAssertEqual_(FOLLOWUP_LAST_GENERIC_GS_, 'no comment logged on the lead yet', 'transcripts: no comment and no transcript stays the no-comment advice');
      // 2026-12-16: the RM's own worded note on the SAME call (within 30 min of its start) wins over the transcript.
      const sameCall = ['L-TX4', 'Test RM One', 'Test RM One: [Call Connected] cx brother did inquire he is out need to call thurday - 2026-11-12 11:05', '', '2026-11-12 11:00 Dialer Test RM One: hello' + 'the customer spoke about the project location and the amenities and the payment plan. '.repeat(5) + 'please call me in the evening'];
      TestAssertEqual_(rmPilotRowWithTranscriptsGs_(sameCall, tci)[2], sameCall[2], 'transcripts: 2026-12-16 a worded RM note on the same call -> the transcript is skipped');
      TestAssertContains_(overnightFollowupHintGs_(sameCall, tci, now, null), 'thursday, the time agreed with the client', 'transcripts: 2026-12-16 the RM note decides (call back Thursday)');
      const laterCall = sameCall.slice(); laterCall[2] = 'Test RM One: [Call Connected] cx brother did inquire he is out need to call thurday - 2026-11-12 10:10';
      TestAssertContains_(rmPilotRowWithTranscriptsGs_(laterCall, tci)[2], 'Call transcript:', 'transcripts: 2026-12-16 a note logged before the call does not hide its transcript');
      const bareNote = sameCall.slice(); bareNote[2] = 'Test RM One: [Ringing] - 2026-11-12 11:05 | admin homesfy: Not Updated - 2026-11-12 11:06';
      TestAssertContains_(rmPilotRowWithTranscriptsGs_(bareNote, tci)[2], 'Call transcript:', 'transcripts: 2026-12-16 a bare tag or stage note does not hide the transcript');
      const merged = rmPilotRowWithTranscriptsGs_(txRow, tci);
      TestAssertEqual_(rmPilotRowWithTranscriptsGs_(merged, tci)[2], merged[2], 'transcripts: merging twice adds nothing (the pilot and the shared engine both merge)');
    }
    { const f2 = buildRow({ internal_status_comments: 'Test RM One: client said call me tomorrow at 4 pm - 2026-11-12 11:00' });
      TestAssertContains_(overnightFollowupHintGs_(f2.row, f2.colIndex, now, null), 'Call back tomorrow at 4 pm, the time agreed with the client.', 'history rule 4: callback at the time agreed in the note'); }
    { const f2 = buildRow({ internal_status_comments: 'Test RM One: client asked for callback - 2026-11-12 11:00' });
      TestAssertContains_(overnightFollowupHintGs_(f2.row, f2.colIndex, now, null), 'Call back at the time agreed with the client; if no time was fixed, call before 12 pm tomorrow and agree one.', 'history rule 4: callback with no time in the note'); }
    { const f2 = buildRow({ internal_status_comments: 'Test RM One: she is in touch other rm - 2026-11-12 11:00' });
      TestAssertContains_(overnightFollowupHintGs_(f2.row, f2.colIndex, now, null), 'Confirm with your TL who owns this customer: if another RM/CP has them, close it; if not, keep following up.', 'history: already with another RM - confirm with TL'); }
    TestAssertContains_(h, 'after 6pm', 'history rule 4: preference clause from an earlier comment is carried');

    // Someone other than the RM: shown with attribution, not dropped.
    f = buildRow({ internal_status_comments: 'Other Caller: Interested, wants visit next week - 2026-11-10 12:00 | Test RM One: busy - 2026-11-12 11:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, ' by Other Caller', 'history: a comment by someone other than the RM is read and attributed');

    // Stage changes: a bare stage change is an event (ignored); a note typed with it is read.
    TestAssertEqual_(historyEntriesGs_('', 'Test RM One: Suspect - 2026-11-10 12:00').length, 0, 'history: a bare stage change is not a comment');
    const stageOnly = historyEntriesGs_('', 'Test RM One: Opportunity / visit fixed for saturday - 2026-11-10 12:00');
    TestAssertEqual_(stageOnly.length + ':' + stageOnly[0].comment, '1:visit fixed for saturday', 'history: the note typed with a stage change is read');
    TestAssertEqual_(historyFollowUpGs_(buildRow({ stage_comments: 'Test RM One: Suspect - 2026-11-10 12:00' }).row, f.colIndex), null, 'history: no worded comment -> null, so the old fallback path runs');

    // ---- 2026-11-20 2nd pass: no single-comment reading of dated data (real case: lead 2276862 in the 17:00 email) ----
    f = buildRow({ internal_status_comments: 'Test RM One:  - 2026-11-18 12:59 | Test RM One:  - 2026-11-19 10:43',
      stage_comments: 'admin homesfy: Not Updated - 2026-11-15 10:35 | Test RM One: Suspect - 2026-11-18 12:59', last_comment: '' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssert_(h.indexOf('"Suspect"') === -1 && h.indexOf('"Not Updated"') === -1, 'single-path: a stage name is never quoted as a comment (got: ' + h + ')');
    TestAssertContains_(h, 'No comment added', 'single-path: blank check-ins + stage changes only -> the no-comment advice');
    f = buildRow({ internal_status_comments: '', stage_comments: '', last_comment: 'Client asked about pricing' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'the comments are not dated, so all', 'single-path: undated old-format data says it could only read one comment');

    // ---- 2026-12-12 (user request): better automatic advice, a generic flag, and every comment read ----
    // Calls dialled but not logged: 10 dials, 1 logged call status, after a conversation (lead 2292257's shape).
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] client interested, wants visit - 2026-11-10 12:00 | Test RM One: [Ringing] - 2026-11-12 11:00', call_attempts: 10 });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, '10 calls dialled but only 2 logged in the CRM', 'dial gap: calls dialled but not logged are called out');
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] client interested, wants visit - 2026-11-10 12:00', call_attempts: 2 });
    TestAssert_(overnightFollowupHintGs_(f.row, f.colIndex, now, null).indexOf('calls dialled but only') === -1, 'dial gap: not shown when the gap is under 2 calls');
    // Generic flag: specific advice -> '', no comment -> a reason, a conversation note the engine cannot read -> a reason.
    f = buildRow({ internal_status_comments: 'Test RM One: client interested, wants pricing - 2026-11-12 11:00' });
    overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertEqual_(FOLLOWUP_LAST_GENERIC_GS_, '', 'generic flag: specific advice is not generic');
    f = buildRow({ internal_status_comments: '', stage_comments: 'admin homesfy: Not Updated - 2026-11-15 10:35', last_comment: '', call_attempts: 0 });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertEqual_(FOLLOWUP_LAST_GENERIC_GS_, 'no comment logged on the lead yet', 'generic flag: no comment -> generic, with the reason');
    TestAssertContains_(h, 'No call made yet.', 'no-comment advice: says nobody has called (lead 2294147)');
    f = buildRow({ internal_status_comments: '', stage_comments: 'admin homesfy: Not Updated - 2026-11-15 10:35', last_comment: '', call_attempts: 1 });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), '1 call dialled but nothing logged in the CRM yet.', 'no-comment advice: dialled but not logged (lead 2294105)');
    // Undated data: EVERY comment is read - an earlier STOP in the list wins over a later no-reach note.
    f = buildRow({ internal_status_comments: 'Test RM One: not interested, bought elsewhere | Test RM One: ringing', stage_comments: '', last_comment: '' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'all 2 were read', 'undated data: every comment is read, not just the last');
    TestAssert_(h.toLowerCase().indexOf('ring') === -1 || h.indexOf('History:') !== -1, 'undated data: the advice is not built from the last "ringing" note alone');
    // A conversation note with no keyword at all -> NO KEYWORD MATCH, quoting the note.
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] spoke about the xyz arrangement - 2026-11-12 11:00' });
    overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(FOLLOWUP_LAST_GENERIC_GS_, 'NO KEYWORD MATCH', 'generic flag: a note no keyword matched is flagged as a keyword miss (got: ' + FOLLOWUP_LAST_GENERIC_GS_ + ')');
    // ownerCommentEntriesGs_: every owner comment, oldest first, others' excluded.
    f = buildRow({ internal_status_comments: 'Test RM One: first - 2026-11-10 12:00 | Other Caller: theirs - 2026-11-11 12:00 | Test RM One: second - 2026-11-12 12:00' });
    TestAssertEqual_(ownerCommentEntriesGs_(f.row, f.colIndex).map(function (e) { return e.comment; }), ['first', 'second'], 'ownerCommentEntriesGs_: every owner comment, oldest first');

    // Real case: lead 2279579 - "Not available on wtsapp" is a no-reach, not a conversation.
    f = buildRow({ RM: 'Mamtaben S 1 Account', internal_status_comments: 'Mamtaben Sosa:  - 2026-11-19 10:11 | Mamtaben Sosa: Not available on wtsapp - 2026-11-19 17:31' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Not spoken to yet.', 'spelling: "wtsapp" is read as WhatsApp, so the note is a no-reach, not a conversation');
    TestAssertEqual_(inferOutcomeGs_('Not available on wtsapp'), inferOutcomeGs_('Not available on whatsapp'), 'spelling: "wtsapp" classifies exactly like "whatsapp"');

    // Every spelling fix: the misspelt comment must classify exactly like the correctly spelt one.
    Object.keys(SPELLING_FIXES_GS_).forEach(function (bad) {
      const good = SPELLING_FIXES_GS_[bad];
      ['client ' + bad + ' today', 'not ' + bad, bad + ' call later'].forEach(function (t) {
        TestAssertEqual_(inferOutcomeGs_(t), inferOutcomeGs_(t.replace(bad, good)), 'spelling fix "' + bad + '" -> "' + good + '" in "' + t + '"');
      });
    });
    TestAssertEqual_(fixSpellingGs_('ringning, wtsapp sent tommorow'), 'ringing, whatsapp sent tomorrow', 'spelling: several fixes in one comment, punctuation kept');
    TestAssertEqual_(fixSpellingGs_('awtsapps constructor'), 'awtsapps constructor', 'spelling: whole words only, and object keys like "constructor" are not touched');

    // ---- 2026-11-20: CRM call status (query v3 "[Status] note") - the three leads checked against Metabase ----
    // 2278821: "Talking to someone else" was logged under Busy - the customer was on another call, never reached.
    f = buildRow({ RM: 'Vijay Katheriya', internal_status_comments: 'Vijay Katheriya: [Busy] Talking to someone else - 2026-11-18 11:16 | ' +
      'Vijay Katheriya: [Ringing] Not answering -- have texted on WhatsApp - 2026-11-19 12:40 | Vijay Katheriya: [Ringing] Not answering - 2026-11-20 12:56' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssert_(h.indexOf('Last real conversation') === -1, 'call status: a note under [Busy] is not a conversation (got: ' + h + ')');
    TestAssertContains_(h, '3 calls since 18 Nov, none answered; last: no answer (20 Nov).', 'call status: every call counted and listed by status');
    TestAssertContains_(h, 'Not spoken to yet.', 'call status: History line says never reached');
    // 2276862: three calls with no notes - Busy, Call Declined, Ringing.
    f = buildRow({ RM: 'Anagha Sangole', internal_status_comments: 'Anagha Sangole: [Busy] - 2026-11-18 12:59 | Anagha Sangole: [Call Declined] - 2026-11-18 19:07 | Anagha Sangole: [Ringing] - 2026-11-19 10:43',
      stage_comments: 'admin homesfy: Not Updated - 2026-11-15 10:35 | Anagha Sangole: Suspect - 2026-11-18 12:59' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, '3 calls since 18 Nov, none answered; last: no answer (19 Nov).', 'call status: calls with no note are still counted');
    TestAssertContains_(h, 'Customer cut the call once.', 'call status: a declined call is called out');
    TestAssert_(h.indexOf('No comment added') === -1 && h.indexOf('"Suspect"') === -1, 'call status: not treated as a lead with no activity (got: ' + h + ')');
    // 2279579: two Ringing calls, the second noting no WhatsApp.
    f = buildRow({ RM: 'Mamtaben S 1 Account', internal_status_comments: 'Mamtaben Sosa: [Ringing] - 2026-11-19 10:11 | Mamtaben Sosa: [Ringing] Not available on wtsapp - 2026-11-19 17:31' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, '2 calls on 19 Nov, none answered', 'call status: both Ringing calls counted');
    TestAssertContains_(h, 'Not on WhatsApp - use SMS.', 'call status: the more specific note (no WhatsApp) still drives the advice');
    // A connected call is a conversation, and a STOP said on it wins; Invalid No is a stop.
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] - 2026-11-10 10:00 | Test RM One: [Call Connected] wants 2bhk, call after 6pm - 2026-11-11 10:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Last spoke 11 Nov (asked for a callback).', 'call status: Call Connected is a real conversation');
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] not interested - 2026-11-11 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Confirm it is final, then close it as Not Interested.', 'call status: a STOP said on a connected call is a STOP');
    f = buildRow({ internal_status_comments: 'Test RM One: [Invalid No] - 2026-11-11 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Check the number with the source, then close it as Wrong Number.', 'call status: Invalid No is a stop');
    // 2026-12-22 (22 Dec 17:00 alert): [Invalid No] with a note that reads as a missed call is still a wrong number.
    f = buildRow({ internal_status_comments: 'Test RM One: [Invalid No] Call not connected, number not on WhatsApp - 2026-11-11 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Check the number with the source, then close it as Wrong Number.', 'call status: Invalid No + "call not connected" is Wrong Number');
    f = buildRow({ internal_status_comments: 'Test RM One: [Invalid No] Temporary out of service, not available on whatsapp - 2026-11-11 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Check the number with the source, then close it as Wrong Number.', 'call status: Invalid No + "out of service" is Wrong Number');
    f = buildRow({ internal_status_comments: 'Test RM One: [Invalid No] not interested - 2026-11-11 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Confirm it is final, then close it as Not Interested.', 'call status: Invalid No keeps a stop reason the note gives');
    // 2026-12-23 (10:00 alert, lead 2301485): the follow-up says what happened and what to do, and is no longer generic.
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] Disscution on WhatsApp - 2026-11-11 10:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Call to confirm what was discussed on WhatsApp (budget, size, timeline), fix a site-visit date and log what was agreed.', 'discussed on WhatsApp: the action');
    TestAssertContains_(h, 'Last spoke 11 Nov (discussed on WhatsApp).', 'discussed on WhatsApp: the reason');
    TestAssert_(h.indexOf('The note does not say what was agreed') === -1, 'discussed on WhatsApp: not the generic text');
    // The classifier: a status with no note maps to the status; the note is classified without the bracket.
    TestAssertEqual_(inferOutcomeGs_('[Ringing]'), 'Ringing / RNR', 'call status: "[Ringing]" alone classifies as Ringing');
    TestAssertEqual_(inferOutcomeGs_('[Call Connected] not interested'), inferOutcomeGs_('not interested'), 'call status: the bracket does not change how the note is read');
    TestAssertEqual_(splitCallStatusGs_('[Some Other] text').status, '', 'call status: an unknown bracket stays part of the note');

    // ---- 2026-11-20: a WhatsApp already sent in the unanswered streak - don't advise sending another (lead 2278821) ----
    f = buildRow({ RM: 'Vijay Katheriya', internal_status_comments: 'Vijay Katheriya: [Busy] Talking to someone else - 2026-11-18 11:16 | ' +
      'Vijay Katheriya: [Ringing] Not answering -- have texted on WhatsApp - 2026-11-19 12:40 | Vijay Katheriya: [Ringing] Not answering - 2026-11-20 12:56' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssert_(!/consider a WhatsApp|send a WhatsApp/i.test(h), 'whatsapp sent: no advice to send another WhatsApp (got: ' + h + ')');
    TestAssertContains_(h, 'WhatsApp sent 19 Nov, no reply.', 'whatsapp sent: says when the WhatsApp went out');
    // Declined call + WhatsApp already sent: the declined note drops its WhatsApp step too.
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] wtsapp msg dropped - 2026-11-10 10:00 | Test RM One: [Call Declined] - 2026-11-11 10:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'Customer cut the call once.', 'whatsapp sent: declined note without the WhatsApp step');
    TestAssert_(h.indexOf('send a WhatsApp') === -1, 'whatsapp sent: misspelt "wtsapp msg dropped" also counts as sent (got: ' + h + ')');
    // Rule 3 (6+ tries over 3+ days) with a WhatsApp already sent.
    f = buildRow({ internal_status_comments: ['2026-11-10 10:00', '2026-11-10 17:00', '2026-11-11 10:00', '2026-11-11 17:00', '2026-11-12 10:00']
      .map(function (t) { return 'Test RM One: [Ringing] - ' + t; }).join(' | ') + ' | Test RM One: [Ringing] whatsapp sent - 2026-11-12 17:00' });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, 'WhatsApp sent 12 Nov, no reply.', 'whatsapp sent: rule 3 wording');
    TestAssertContains_(h, 'Not Contactable', 'whatsapp sent: rule 3 still advises closing after 2 more days');
    // A WhatsApp sent BEFORE the last real conversation does not count, and "not on WhatsApp" is not a sent message.
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] texted on whatsapp - 2026-11-10 10:00 | Test RM One: [Call Connected] interested, call tomorrow - 2026-11-11 10:00 | Test RM One: [Ringing] - 2026-11-12 10:00' });
    TestAssert_(overnightFollowupHintGs_(f.row, f.colIndex, now, null).indexOf('WhatsApp sent') === -1, 'whatsapp sent: one sent before the last conversation is not counted');
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] Not available on wtsapp - 2026-11-12 10:00' });
    TestAssert_(overnightFollowupHintGs_(f.row, f.colIndex, now, null).indexOf('WhatsApp sent') === -1, 'whatsapp sent: "not available on WhatsApp" is not a sent message');
    // Without a WhatsApp in the streak the advice is unchanged.
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] - 2026-11-12 10:00' });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), '+ send WhatsApp. No answer on the only call (12 Nov). Not spoken to yet. No WhatsApp sent yet.', 'whatsapp sent: no WhatsApp in the streak -> normal advice');

    // ---- 2026-11-20: count every dial (call_attempts), not only the calls logged with a status (lead 2278821: 4 logged, 11 dialled) ----
    const lead2278821 = 'Vijay Katheriya: [Busy] Talking to someone else - 2026-11-18 11:16 | Vijay Katheriya: [Ringing] Not answering -- have texted on WhatsApp - 2026-11-19 12:40 | ' +
      'Vijay Katheriya: [Ringing] Not answering - 2026-11-20 12:56 | Vijay Katheriya: [Ringing] Not answering - 2026-11-20 17:59';
    f = buildRow({ RM: 'Vijay Katheriya', internal_status_comments: lead2278821, call_attempts: 11, call_count: 0 });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssertContains_(h, '11 calls since 18 Nov, none answered; last: no answer (20 Nov). Never spoken to.', 'dials: the dial total is used, with the logged statuses alongside');
    TestAssertContains_(h, 'Not Contactable', 'dials: 11 dials over 3 days reaches the 6+ tries rule');
    TestAssertContains_(h, 'WhatsApp sent 19 Nov, no reply.', 'dials: the WhatsApp-already-sent note still applies');
    // Fewer dials than logged tries (or no column): the logged count stands.
    f = buildRow({ RM: 'Vijay Katheriya', internal_status_comments: lead2278821, call_attempts: 2 });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), '4 calls since 18 Nov, none answered', 'dials: never fewer than the logged tries');
    // A connected call in the logs while no status says connected -> flag a possibly unlogged conversation.
    f = buildRow({ internal_status_comments: 'Test RM One: [Ringing] - 2026-11-12 10:00', call_attempts: 3, call_count: 1 });
    TestAssertContains_(overnightFollowupHintGs_(f.row, f.colIndex, now, null), 'Call logs show 1 connected call', 'dials: connected call with no conversation logged is flagged');
    // After a real conversation the lifetime dial count is not used (it can't be split before/after the conversation).
    f = buildRow({ internal_status_comments: 'Test RM One: [Call Connected] interested - 2026-11-10 10:00 | Test RM One: [Ringing] - 2026-11-12 10:00', call_attempts: 9, call_count: 1 });
    h = overnightFollowupHintGs_(f.row, f.colIndex, now, null);
    TestAssert_(h.indexOf('dials') === -1 && h.indexOf('connected call') === -1, 'dials: not used once the customer was reached (got: ' + h + ')');

    // ---- 2026-11-20: dial day span from lead creation; ignore very short connects; no closing while connects are unexplained ----
    const e2276862 = historyEntriesGs_('Anagha Sangole: [Busy] - 2026-11-18 12:59 | Anagha Sangole: [Call Declined] - 2026-11-18 19:07 | Anagha Sangole: [Ringing] - 2026-11-19 10:43', '');
    h = historyDecideGs_(e2276862, 'Anagha Sangole', 14, 4, 129, '2026-11-15 10:34:47');
    TestAssertContains_(h, '14 calls since 15 Nov', 'span: the dial count runs from the lead creation date');
    TestAssertContains_(h, '4 connected calls (2 min 9 s talk time)', 'span: connected calls flagged with their talk time');
    TestAssert_(h.indexOf('do not close it as Not Contactable yet') !== -1 && h.indexOf('2 more days') === -1,
      'span: no close advice while connected calls are unexplained (got: ' + h + ')');
    h = historyDecideGs_(e2276862, 'Anagha Sangole', 14, 0, 0, '2026-11-15 10:34:47');
    TestAssertContains_(h, 'close it as Not Contactable', 'span: 14 dials over 5 days with no connects -> the 6+ tries rule fires');
    h = historyDecideGs_(e2276862, 'Anagha Sangole', 14, 0, 0, new Date('2026-11-15T10:34:47+05:30'));
    TestAssertContains_(h, '14 calls since 15 Nov', 'span: a Date creation value works too');
    // 2279579: a 1-second connect is not flagged.
    const e2279579 = historyEntriesGs_('Mamtaben Sosa: [Ringing] - 2026-11-19 10:11 | Mamtaben Sosa: [Ringing] Not available on wtsapp - 2026-11-19 17:31', '');
    h = historyDecideGs_(e2279579, 'Mamtaben S 1 Account', 1, 1, 1, '2026-11-19 10:09:58');
    TestAssert_(h.indexOf('connected call') === -1, 'short connect: a 1-second connected call is not flagged (got: ' + h + ')');
    TestAssertContains_(historyDecideGs_(e2279579, 'Mamtaben S 1 Account', 3, 1, 12, '2026-11-19'), '1 connected call (12 s talk time)', 'short connect: 10 s or more is flagged');
    TestAssertEqual_(historyTalkTimeGs_(129) + ' / ' + historyTalkTimeGs_(60) + ' / ' + historyTalkTimeGs_(9), '2 min 9 s / 1 min / 9 s', 'talk time formatting');
    TestAssertEqual_(historyDayKeyGs_('11/5/2026 10:00:00') + ' ' + historyDaysBetweenGs_('2026-11-15', '2026-11-19'), '2026-11-05 5', 'day key from m/d/y and inclusive day count');

    // ---- 2026-11-23: read every comment, quote none; requirement known but no Opportunity (real case: lead 2281814) ----
    const e2281814 = historyEntriesGs_('Saurabh M S: [Call Connected] Looking for 1bhk low budget 75L 500 carpet - 2026-11-22 13:57 | ' +
      'Akash Gaikwad: [Ringing] - 2026-11-22 15:04 | Akash Gaikwad: [Ringing] - 2026-11-23 10:15 | Avinash Khare: [Busy] Busy, message dropped - 2026-11-23 12:02', '');
    h = historyDecideGs_(e2281814, 'Saurabh M S', 4, 1, 130, '2026-11-22 13:44:54', 'Suspect');
    TestAssertContains_(h, 'wants 1 BHK, budget ₹75 L, 500 sq ft carpet. Still at Suspect, no Opportunity yet.', 'opportunity: requirement facts from the comments + the stage');
    TestAssertContains_(h, 'create the Opportunity', 'opportunity: the next step is to create the Opportunity');
    TestAssertContains_(h, '3 calls unanswered since; last: line was busy (23 Nov).', 'opportunity: the unanswered calls since the conversation are counted');
    TestAssert_(h.indexOf('Looking for 1bhk') === -1 && h.indexOf('confirm their actual range') === -1, 'opportunity: no comment quoted, no redundant budget clause (got: ' + h + ')');
    TestAssertContains_(h, 'Last spoke 22 Nov', 'opportunity: says when the customer was last reached');
    // Already an Opportunity (or later) -> the ordinary rules, with the requirement as a fact line.
    h = historyDecideGs_(e2281814, 'Saurabh M S', 4, 1, 130, '2026-11-22', 'Opportunity');
    TestAssert_(h.indexOf('no Opportunity yet') === -1, 'opportunity: not raised once the lead is an Opportunity (got: ' + h + ')');
    TestAssertContains_(h, 'wants 1 BHK, budget ₹75 L, 500 sq ft carpet', 'opportunity: requirement still shown as facts');
    // No stage known (old callers) -> the rule cannot fire.
    TestAssert_(historyDecideGs_(e2281814, 'Saurabh M S').indexOf('no Opportunity yet') === -1, 'opportunity: needs a known pre-Opportunity stage');
    // Stop on a connected call counts as reached (real case: lead 2281664), and nothing is quoted.
    const e2281664 = historyEntriesGs_('Kamlesh Tawale: [Call Connected] Not interested no requirements - 2026-11-22 11:14 | Kamlesh Tawale: [Ringing] - 2026-11-22 12:01 | ' +
      'Sajid Mulani: [Call Connected] Broker - 2026-11-22 15:34 | Akash Gaikwad: [Call Connected] Not looking - 2026-11-22 18:49 | Kamlesh Tawale: [Ringing] - 2026-11-22 19:15', '');
    h = historyDecideGs_(e2281664, 'Akash Gaikwad', 5, 2, 32, '2026-11-21 23:08:26', 'Suspect');
    TestAssertContains_(h, 'Logged 22 Nov: not interested / not looking. Earlier also: a broker / channel partner.', 'stop: newest stop in plain words, earlier different stops listed');
    TestAssert_(h.indexOf('spoken to') === -1, 'stop: a stop said on a connected call counts as reached (got: ' + h + ')');
    TestAssert_(h.indexOf('connected call') === -1, 'stop: no unlogged-connected-call warning once a connected call is logged');
    // Requirement fact parsing: ranges, misspellings, newest mention wins.
    const fx = historyFactsGs_(historyEntriesGs_('A: needs 2/3 bhk 1-1.2cr - 2026-11-10 10:00 | A: now says 3bhk, 1.5 crore, 950 sqft - 2026-11-11 10:00', ''));
    TestAssertEqual_(fx.text, '3 BHK, budget ₹1.5 Cr, 950 sq ft carpet', 'facts: the newest mention of each fact wins');
    TestAssertEqual_(historyFactsGs_(historyEntriesGs_('A: 2 or 3 bhk under 1-1.2cr - 2026-11-10 10:00', '')).text, '2 or 3 BHK, budget ₹1-1.2 Cr', 'facts: configuration and budget ranges');
    TestAssertEqual_(historyFactsGs_(historyEntriesGs_('A: [Ringing] - 2026-11-10 10:00', '')).text, '', 'facts: none when no comment mentions them');

    // ---- 2026-11-25 (user request: "make it more readable to sales team ... add whatsapp"): action first, clock deadline ----
    const at1005 = new Date('2026-11-25T10:05:00+05:30'), at1830 = new Date('2026-11-25T18:30:00+05:30'), at1610 = new Date('2026-11-25T16:10:00+05:30');
    TestAssertEqual_([historySoonGs_(at1005), historySoonGs_(at1610), historySoonGs_(at1830), historySoonGs_(null)].join(' / '),
      'before 12 pm / before 6 pm / tomorrow before 11 am / today', 'readable: "soon" deadline is about 2 hours ahead, in IST');
    TestAssertEqual_(historyOtherSlotGs_(at1005) + ' / ' + historyOtherSlotGs_(at1610), 'this evening, after 5 pm / tomorrow morning, before 11 am', 'readable: a different part of the day');
    // Real case: lead 2283515 in the 10:00 email of 25 Nov - one Busy call on 24 Nov.
    TestAssertEqual_(historyDecideGs_(historyEntriesGs_('Firoj Shaikh: [Busy] - 2026-11-24 18:40', ''), 'Firoj Shaikh', 1, 0, 0, '2026-11-24', 'Not Updated', at1005),
      'Call again before 12 pm + send WhatsApp. Line was busy on the only call (24 Nov). Not spoken to yet. No WhatsApp sent yet.', 'readable: lead 2283515');
    // 2026-11-25 (Snehil): "Connected On Whatsapp" = the RM messaged the client on WhatsApp; they still need to connect.
    h = historyDecideGs_(historyEntriesGs_('A: [Ringing] - 2026-11-23 10:00 | A: [Connected On Whatsapp] Details shared in WhatsApp waiting for the response - 2026-11-24 12:00', ''), 'A', 0, 0, 0, '', 'Suspect', at1005);
    TestAssertEqual_(h, 'Call before 12 pm. 2 calls since 23 Nov, none answered; last: only a WhatsApp sent (24 Nov). Not spoken to yet. WhatsApp sent 24 Nov, no reply.', 'whatsapp: Connected On Whatsapp is a WhatsApp sent, not a reply');
    TestAssertEqual_(inferOutcomeGs_('[Connected On Whatsapp] WhatsApp message shared'), 'WhatsApp Sent', 'whatsapp: Connected On Whatsapp classifies as WhatsApp Sent');
    // 2026-11-25 (Snehil): "don't call again n again" asks for fewer calls (still deciding), not DND (lead 2282154); "fake lead" is junk (lead 2283431).
    ['She said don\'t call again n again i will check details once I get free and let you know', 'dont call again and again', 'client said do not call me repeatedly', 'she said don\u2019t call so many times']
      .forEach(function (s) { TestAssertEqual_(inferOutcomeGs_(s), 'Considering', 'classifier: "' + s + '" is still deciding, not DND'); });
    ['don\'t call again', 'do not call', 'stop calling', 'dnd'].forEach(function (s) { TestAssertEqual_(inferOutcomeGs_(s), 'Do Not Disturb', 'classifier: "' + s + '" stays DND'); });
    ['Seems like a fake lead', 'fake client', 'not genuine'].forEach(function (s) { TestAssertEqual_(inferOutcomeGs_(s), 'Junk / Duplicate Lead', 'classifier: "' + s + '" is junk'); });
    h = historyDecideGs_(historyEntriesGs_('Shreyang Chudasama: [Ringing] WhatsApp message shared - 2026-11-24 17:37 | Shreyang Chudasama: [Ringing] - 2026-11-24 18:08 | ' +
      'Danish Shaikh: [Ringing] Ring - 2026-11-24 18:26 | Shreyang Chudasama: [Connected On Whatsapp] Seems like a fake lead - 2026-11-25 12:14', ''), 'Danish Shaikh', 3, 0, 0, '2026-11-24 17:33:52', 'Suspect', new Date('2026-11-25T17:05:00+05:30'));
    TestAssert_(h.indexOf('Check it quickly, then close it with the right reason.') === 0 && h.indexOf('not a genuine enquiry') !== -1, 'lead 2283431: "fake lead" -> check and close (got: ' + h + ')');
    // The email shows the action in bold; the rest stays escaped plain text.
    TestAssertEqual_(followupCellHtmlGs_('Call now. Reason <x>.'), '<b>Call now.</b> Reason &lt;x&gt;.', 'readable: the email cell bolds the action');
    TestAssertEqual_(followupCellHtmlGs_('No sentence break'), 'No sentence break', 'readable: no sentence break -> plain text');
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runFollowupEngineTestsNow() { runFollowupEngineTests_(); }
