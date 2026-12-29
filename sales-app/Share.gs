/**
 * Share.gs - "Share screenshot with dev": emails one picture and a comment to the developer. The page shows the sender the picture first.
 * Each one is also a row in App_Log (kind dev_note, no picture), which is what the daily limits count.
 */
function saShareWithDev_(ss, session, req) {
  const comment = String(req.comment || '').trim();
  if (!comment) throw saFail_('Write what is wrong or what you need.');
  if (comment.length > SA_COMMENT_MAX_) throw saFail_('Keep the comment under ' + SA_COMMENT_MAX_ + ' characters.');
  const shot = saShot_(req.image);
  const to = saProperty_('SALES_APP_DEV_EMAIL') || saEmailList_(saProperty_('SALES_APP_ADMINS'))[0];
  if (!to) throw saFail_('No developer is set up to receive this yet.');
  saCheckShareLimit_(saReadTab_(ss, SA_TABS_.log), session.email, saStamp_(new Date()).slice(0, 10));

  const screen = String(req.screen || '').slice(0, 300);
  MailApp.sendEmail({
    to: to, replyTo: session.email, name: 'Sales to-do app', subject: 'Sales app: screenshot from ' + session.actorName,
    body: comment + '\n\nFrom: ' + session.actorName + ' (' + session.email + ')' + (session.viewAs ? '\nViewing as: ' + session.name : '') +
      '\nScreen: ' + screen + '\nTime: ' + saStamp_(new Date()) + ' IST',
    attachments: [Utilities.newBlob(Utilities.base64Decode(shot.data), shot.type, 'screenshot.' + shot.ext)],
  });
  saAppendLog_(ss, session, { kind: 'dev_note', rm_key: session.selfKeys[0] || '', comment: comment });
}

// Only a real PNG or JPEG data URL of a sensible size. Pure.
function saShot_(image) {
  const text = String(image || '');
  if (!text) throw saFail_('Add a screenshot first.');
  if (text.length > SA_SHOT_MAX_CHARS_) throw saFail_('That picture is too large. Try a smaller one.');
  const m = /^data:image\/(png|jpeg);base64,(iVBORw0KGgo|\/9j\/)/.exec(text);
  if (!m || (m[1] === 'png') !== (m[2] !== '/9j/')) throw saFail_('Only a PNG or JPEG picture can be sent.');
  return { type: 'image/' + m[1], ext: m[1] === 'png' ? 'png' : 'jpg', data: text.slice(text.indexOf(',') + 1) };
}

// Pure.
function saCheckShareLimit_(logRows, email, today) {
  const sent = logRows.filter(function (r) { return String(r.kind) === 'dev_note' && saStamp_(r.at).slice(0, 10) === today; });
  const mine = sent.filter(function (r) { return String(r.by_email) === email; });
  if (mine.length >= SA_SHARES_PER_DAY_.person || sent.length >= SA_SHARES_PER_DAY_.all) throw saFail_('The daily limit for screenshots is reached. Try again tomorrow.');
}
